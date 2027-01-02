import type { KumikiError, RegisteredCapabilities } from "@kumikijs/compiler";
import { check, parseSource } from "@kumikijs/compiler";
import { readProgram } from "@kumikijs/compiler/node";
import type { TestResult } from "@kumikijs/runtime";
import { formatDiagnostic } from "../diagnostic.ts";
import { inTurn, type LoadOptions } from "../load.ts";
import { touchedLockViolation } from "../mutate/commit.ts";
import { authorOf } from "../mutate/op-log.ts";
import { runTestsThisTurn } from "../smoke.ts";
import { loadSource } from "../store.ts";
import { messageOf } from "../text.ts";
import {
  advisory,
  applyFixPlan,
  type FixBlock,
  planFix,
  type RefusedRepair,
  repairable,
  writeFix,
} from "./compile.ts";
import { type CompilePatch, type PlacedPatch, placed, type SkipReason } from "./patch.ts";
import { planTestPatches, testBodyLineRanges } from "./test-patch.ts";

type FixFromTestStatus =
  | {
      ok: false;
      status: "no-patch";
      /** Compile-tier blockage: file has errors and none are auto-repairable. */
      compileErrors?: KumikiError[];
      /** Test runner threw before any test could execute. */
      testRunError?: string;
      /** Behavioral tier: the target test failed but no deterministic literal repair exists. */
      failingTest?: TestResult;
      reason?: string;
      /** The tied names, sorted, when `reason` is `close-names-tied`. */
      candidates?: string[];
      compileFixes?: number;
    }
  | {
      ok: true;
      status: "compile-proposed";
      compileFixes: number;
      compilePatches: CompilePatch[];
      /** The repairs a write would leave out. */
      refused: RefusedRepair[];
    }
  | {
      ok: false;
      status: "compile-blocked";
      compileErrors: KumikiError[];
      blocked: FixBlock;
    }
  | {
      ok: false;
      status: "compile-remaining";
      compileFixes: number;
      compileErrors?: KumikiError[];
    }
  | {
      ok: false;
      status: "not-found";
      availableTests: string[];
      compileFixes?: number;
    }
  | {
      ok: false;
      /**
       * A compile repair renamed a section of the test, which so ran for the first time with what
       * that section holds, and fails. Its `expect` may have been written for a run without it.
       */
      status: "test-changed";
      failingTest: TestResult;
      compileFixes: number;
    }
  | {
      ok: true;
      status: "already-pass";
      pass: true;
      compileFixes?: number;
    }
  | {
      ok: true;
      /** With the patch, the test passes, and so does each one that passed before. */
      status: "proposed";
      patch: PlacedPatch;
      compileFixes?: number;
    }
  | {
      ok: true;
      status: "applied";
      pass: true;
      patch: PlacedPatch;
      regressed: [];
      compileFixes?: number;
    }
  | {
      ok: false;
      /** No patch there is for the test is one to write: `patch`, the best, is refused, and why. */
      status: "test-blocked";
      patch: PlacedPatch;
      blocked: TestPatchBlock;
      /** The other patches, each refused too. */
      others: RefusedTestPatch[];
      compileFixes?: number;
    }
  | {
      ok: false;
      status: "write-failed";
      phase: "compile" | "test";
      writeError: string;
      compileFixes?: number;
      patch?: PlacedPatch;
    };

export type TestPatchBlock =
  | Extract<FixBlock, { reason: "parse-error" | "introduced" | "locked" }>
  | { reason: "test-runner-threw"; message: string }
  | { reason: "named-test-missing" }
  | { reason: "still-fails"; failingTest: TestResult }
  | {
      reason: "regressed";
      regressed: string[];
      /** The patched run's result for each of `regressed` that still ran. */
      failingTests: TestResult[];
    };

/** A patch that does not repair the test, or breaks something else. */
export type RefusedTestPatch = { patch: PlacedPatch; blocked: TestPatchBlock };

export type FixFromTestOutcome = FixFromTestStatus & {
  warnings: KumikiError[];
  /** The compile repairs that were written, or in a dry run would be: `compileFixes` counts them. */
  compilePatches?: CompilePatch[];
  /** The program as the run found it. */
  before: string;
  /** The program as the run left it. */
  after: string;
};

function noCompilePatch(
  compileErrors: KumikiError[],
  skipped: SkipReason[],
): Extract<FixFromTestStatus, { status: "no-patch" }> {
  const first = skipped[0];
  return {
    ok: false,
    status: "no-patch",
    compileErrors,
    reason: first?.reason ?? "every-patch-declined",
    ...(first?.candidates === undefined ? {} : { candidates: first.candidates }),
  };
}

type FixFromTestOptions = Pick<LoadOptions, "toolchainIcons"> & {
  /** The agent that makes the repair, whom another one's lock refuses. */
  author?: string | undefined;
  signal?: AbortSignal | undefined;
};

/**
 * Repairs compile errors first (a file that does not compile cannot run its tests), then the named
 * test, unless a compile repair changed what that test says: then its first real result is reported,
 * and a repair to match it is left to another call. The whole repair is one turn on the page and starts from the file as that turn finds it,
 * so what a run before it wrote is what gets repaired. Aborting `signal` keeps it from writing.
 */
export function runFixFromTest(
  path: string,
  testName: string,
  apply: boolean,
  capabilities: RegisteredCapabilities = [],
  opts: FixFromTestOptions = {},
): Promise<FixFromTestOutcome> {
  return inTurn(() => fixFromTestThisTurn(path, testName, apply, capabilities, opts), opts.signal);
}

async function fixFromTestThisTurn(
  path: string,
  testName: string,
  apply: boolean,
  capabilities: RegisteredCapabilities,
  { signal, toolchainIcons = false, author }: FixFromTestOptions,
): Promise<FixFromTestOutcome> {
  const runTests = (source: string): Promise<TestResult[]> =>
    runTestsThisTurn(source, capabilities, { sourcePath: path, toolchainIcons });
  const source = readProgram(path);
  let store = loadSource(source);
  const firstPass = check(store.program, { capabilities });
  const compileErrors = repairable(firstPass);
  let warnings = advisory(firstPass);
  let after = source;
  const stamp = <T extends FixFromTestStatus>(
    o: T,
  ): T & Pick<FixFromTestOutcome, "warnings" | "before" | "after"> => ({
    ...o,
    warnings,
    before: source,
    after,
  });
  let compileFixes = 0;
  let compilePatches: CompilePatch[] = [];
  let sectionRenamed = false;
  if (compileErrors.length > 0) {
    if (!apply) {
      const { patches, refused, skipped, blocked } = planFix(path, undefined, capabilities, author);
      if (blocked !== undefined) {
        return stamp({ ok: false, status: "compile-blocked", compileErrors, blocked });
      }
      if (patches.length === 0) return stamp(noCompilePatch(compileErrors, skipped));
      return stamp({
        ok: true,
        status: "compile-proposed",
        compileFixes: patches.length,
        compilePatches: patches,
        refused,
      });
    }
    const result = applyFixPlan(path, undefined, capabilities, author);
    warnings = result.warnings;
    if (result.applied === 0) {
      if (result.writeError !== undefined) {
        return stamp({
          ok: false,
          status: "write-failed",
          phase: "compile",
          writeError: result.writeError,
          compileFixes: result.approved,
        });
      }
      if (result.blocked !== undefined) {
        return stamp({
          ok: false,
          status: "compile-blocked",
          compileErrors,
          blocked: result.blocked,
        });
      }
      return stamp(noCompilePatch(compileErrors, result.skipped));
    }
    compileFixes = result.applied;
    compilePatches = result.written;
    after = result.after;
    const lines = store.defs.find((e) => e.def.kind === "TestDef" && e.name === testName)?.range;
    sectionRenamed = result.written.some(
      ({ code, diagnostic: { pos } }) =>
        code === "E0714" &&
        lines !== undefined &&
        pos.line >= lines.startLine &&
        pos.line <= lines.endLine,
    );
    if (result.remaining.length > 0) {
      return stamp({
        ok: false,
        status: "compile-remaining",
        compileFixes,
        compilePatches,
        compileErrors: result.remaining,
      });
    }
    store = loadSource(result.after);
  }
  const fixedCount = compileFixes ? { compileFixes, compilePatches } : {};

  let before: TestResult[];
  try {
    before = await runTests(store.source);
  } catch (e) {
    return stamp({
      ok: false,
      status: "no-patch",
      testRunError: messageOf(e),
      reason: "test-runner-threw",
      ...fixedCount,
    });
  }
  const target = before.find((r) => r.name === testName);
  if (!target) {
    return stamp({
      ok: false,
      status: "not-found",
      availableTests: before.map((r) => r.name),
      ...fixedCount,
    });
  }
  if (target.pass) {
    return stamp({ ok: true, status: "already-pass", pass: true, ...fixedCount });
  }
  if (sectionRenamed) {
    return stamp({
      ok: false,
      status: "test-changed",
      failingTest: target,
      compileFixes,
      compilePatches,
    });
  }

  const planned = planTestPatches(store.source, target, testBodyLineRanges(store), store);
  const refused: RefusedTestPatch[] = [];
  const tried = new Set<string>();
  for (const plan of planned.patches) {
    const patched = plan.apply(store.source);
    // Two strategies can come to one edit.
    if (tried.has(patched)) continue;
    tried.add(patched);
    const patch = placed(store, plan);
    // Before the gate, as for a compile fix: a patch the lock refuses is never run.
    const locked = touchedLockViolation(path, store.source, patched, authorOf(author));
    if (locked !== undefined) {
      refused.push({ patch, blocked: { reason: "locked", message: locked } });
      continue;
    }
    const gate = await gateTestPatch(patched, testName, before, runTests, capabilities);
    if (gate.blocked !== undefined) {
      refused.push({ patch, blocked: gate.blocked });
      continue;
    }
    if (!apply) return stamp({ ok: true, status: "proposed", patch, ...fixedCount });
    signal?.throwIfAborted();
    // Written by the compile tier's writer, which asks the lock again as it stands at the write.
    const unwritten = writeFix(path, store.source, patched, author);
    if (unwritten !== undefined && "blocked" in unwritten) {
      const { blocked } = unwritten;
      return stamp({
        ok: false,
        status: "test-blocked",
        patch,
        blocked,
        others: refused,
        ...fixedCount,
      });
    }
    if (unwritten !== undefined) {
      return stamp({
        ok: false,
        status: "write-failed",
        phase: "test",
        writeError: unwritten.writeError,
        patch,
        ...fixedCount,
      });
    }
    warnings = gate.warnings;
    after = patched;
    return stamp({ ok: true, status: "applied", pass: true, patch, regressed: [], ...fixedCount });
  }
  const [best, ...others] = refused;
  if (best !== undefined) {
    return stamp({ ok: false, status: "test-blocked", ...best, others, ...fixedCount });
  }
  return stamp({
    ok: false,
    status: "no-patch",
    failingTest: target,
    reason: planned.reason,
    ...fixedCount,
  });
}

/** Why the gate refused a test patch, or the warnings of the source it let through. */
type TestGateVerdict =
  | { blocked: Exclude<TestPatchBlock, { reason: "locked" }> }
  | { blocked?: undefined; warnings: KumikiError[] };

/** Refuses a test patch that breaks the file, leaves the test failing, or fails a passing test. */
async function gateTestPatch(
  patched: string,
  testName: string,
  before: readonly TestResult[],
  runTests: (source: string) => Promise<TestResult[]>,
  capabilities: RegisteredCapabilities,
): Promise<TestGateVerdict> {
  const diagnostics = check(parseSource(patched).program, { capabilities });
  const introduced = repairable(diagnostics);
  const unparsed = introduced.find((d) => d.code === "E0000");
  if (unparsed !== undefined) {
    return { blocked: { reason: "parse-error", message: formatDiagnostic(unparsed) } };
  }
  if (introduced.length > 0) return { blocked: { reason: "introduced", introduced } };
  let after: TestResult[];
  try {
    after = await runTests(patched);
  } catch (e) {
    return { blocked: { reason: "test-runner-threw", message: messageOf(e) } };
  }
  const named = after.find((r) => r.name === testName);
  if (named === undefined) return { blocked: { reason: "named-test-missing" } };
  if (!named.pass) return { blocked: { reason: "still-fails", failingTest: named } };
  const regressed = before
    .filter((b) => b.pass && after.find((r) => r.name === b.name)?.pass !== true)
    .map((b) => b.name);
  if (regressed.length === 0) return { warnings: advisory(diagnostics) };
  const failingTests = after.filter((r) => regressed.includes(r.name));
  return { blocked: { reason: "regressed", regressed, failingTests } };
}
