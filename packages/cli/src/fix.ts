import type { KumikiError, RegisteredCapabilities } from "@kumikijs/compiler";
import { formatDiagnostic } from "./diagnostic.ts";
import {
  advisoryRepairs,
  applyFixPlan,
  type FixBlock,
  type FixPlan,
  planFix,
  type RefusedRepair,
} from "./fix/compile.ts";
import { type FixFromTestOutcome, type RefusedTestPatch, runFixFromTest } from "./fix/from-test.ts";
import type { PlacedPatch } from "./fix/patch.ts";
import { failureLines } from "./smoke.ts";
import { definitionsChanged } from "./source-changes.ts";
import { plural } from "./text.ts";

export {
  advisoryRepairs,
  applyFixPlan,
  type FixApplyResult,
  type FixBlock,
  type FixPlan,
  type GateVerdict,
  gateComposed,
  planFix,
  planFixes,
  planFixesExplained,
  type RefusedRepair,
} from "./fix/compile.ts";
export {
  type FixFromTestOutcome,
  type RefusedTestPatch,
  runFixFromTest,
  type TestPatchBlock,
} from "./fix/from-test.ts";
export type {
  AutoPatch,
  CompilePatch,
  PatchAnchor,
  PlacedPatch,
  SkipReason,
} from "./fix/patch.ts";
export { iterStringLiterals, planTestPatch, planTestPatchExplained } from "./fix/test-patch.ts";

function verdict(headline: string, warnings: KumikiError[]): string {
  return warnings.length > 0 ? `${headline} (${plural(warnings.length)})` : headline;
}

/** What a patch does, and the definitions it does it in. */
export function describePatch({ description, changes }: PlacedPatch): string {
  const where = definitionsChanged(changes);
  return where.length === 0 ? description : `${description} in ${where.join(", ")}`;
}

/** Each repair of a plan under the diagnostic it answers, and why for one that is not written. */
export function proposalLines({
  patches,
  refused,
}: Pick<FixPlan, "patches" | "refused">): string[] {
  return [
    ...patches.flatMap((p) => [formatDiagnostic(p.diagnostic), `  fix: ${describePatch(p)}`]),
    ...refused.flatMap((r) => [formatDiagnostic(r.patch.diagnostic), ...refusedLines(r)]),
  ];
}

/** A repair that is not written, and the errors it would have added. */
const refusedLines = ({ patch, blocked }: RefusedRepair): string[] => [
  `  refused: ${describePatch(patch)} (${refusal(blocked)})`,
  ...introducedLines(blocked).map((line) => `  ${line}`),
];

function refusal(blocked: FixBlock): string {
  switch (blocked.reason) {
    case "parse-error":
      return `the program would no longer parse: ${blocked.message}`;
    case "resolved-none":
      return "it resolves none of the reported diagnostics";
    case "locked":
      return blocked.message;
    case "introduced": {
      const { length } = blocked.introduced;
      return `it would add ${length} error${length === 1 ? "" : "s"}`;
    }
  }
}

/** The errors a repair would have added, each at its place in the text it would have written. */
const introducedLines = (blocked: FixBlock): string[] =>
  blocked.reason === "introduced"
    ? blocked.introduced.map((d) => `  new: ${formatDiagnostic(d)}`)
    : [];

/** The warnings themselves, under whatever verdict or diagnostic list precedes them. */
function reportWarnings(warnings: KumikiError[]): void {
  for (const w of warnings) console.error(formatDiagnostic(w));
}

/** Why no repair was written, for a plan that had some. */
export function refusalLines(blocked: FixBlock | undefined): string[] {
  if (blocked === undefined) return ["(no auto-patches available)"];
  const why =
    blocked.reason === "locked"
      ? // The lock's own message goes to stderr (`lockRefusal`), as the write verbs print it.
        "a definition it changes is locked by another agent"
      : refusal(blocked);
  return [`(auto-patch refused: ${why})`, ...introducedLines(blocked)];
}

/** Prints a lock refusal's message on stderr, word for word as the write verbs print it. */
function lockRefusal(blocked: FixBlock | undefined): void {
  if (blocked?.reason === "locked") console.error(blocked.message);
}

export function fixCmd(
  path: string,
  apply: boolean,
  onlyCode?: string,
  capabilities: RegisteredCapabilities = [],
  author?: string,
): number {
  const reportRest = (warnings: KumikiError[]): void => {
    reportWarnings(warnings);
    for (const code of advisoryRepairs(warnings)) {
      if (code !== onlyCode) console.error(`  repair ${code}: kumiki fix ${path} ${code}`);
    }
  };
  if (!apply) {
    const plan = planFix(path, onlyCode, capabilities, author);
    const { errors, warnings, targets, patches, refused, skipped } = plan;
    const failed = errors.length > 0 ? 1 : 0;
    if (targets.length === 0 && errors.length === 0) {
      console.log(verdict("no errors", warnings));
      reportRest(warnings);
      return 0;
    }
    if (patches.length + refused.length === 0) {
      console.log("(no auto-patches available)");
      for (const e of errors) console.error(formatDiagnostic(e));
      reportRest(warnings);
      return failed;
    }
    for (const line of proposalLines(plan)) console.log(line);
    if (skipped.length > 0) {
      console.log(`(no auto-patch for ${skipped.length} of ${targets.length})`);
      for (const s of skipped) console.error(`${formatDiagnostic(s.diagnostic)} [${s.reason}]`);
    }
    const told = new Set(
      [...patches, ...refused.map((r) => r.patch), ...skipped].map((p) => p.diagnostic),
    );
    if (targets !== errors) for (const e of errors) console.error(formatDiagnostic(e));
    reportRest(warnings.filter((w) => !told.has(w)));
    return failed;
  }
  const result = applyFixPlan(path, onlyCode, capabilities, author);
  if (result.applied === 0) {
    if (result.writeError) {
      console.error(`could not write fixes to ${path}: ${result.writeError}`);
      return 1;
    }
    if (result.remaining.length === 0 && result.blocked === undefined) {
      console.log(verdict("no errors", result.warnings));
      reportRest(result.warnings);
      return 0;
    }
    for (const line of refusalLines(result.blocked)) console.log(line);
    lockRefusal(result.blocked);
    for (const e of result.remaining) console.error(formatDiagnostic(e));
    reportRest(result.warnings);
    return 1;
  }
  const printWritten = (): void => {
    for (const p of result.written) console.log(`  fix: ${describePatch(p)}`);
  };
  if (result.remaining.length === 0) {
    console.log(verdict(`applied ${result.applied} fix(es) — file now clean`, result.warnings));
    printWritten();
    reportRest(result.warnings);
    return 0;
  }
  console.log(`applied ${result.applied} fix(es) — ${result.remaining.length} error(s) remain`);
  printWritten();
  for (const r of result.refused) for (const line of refusedLines(r)) console.log(line);
  for (const e of result.remaining) console.error(formatDiagnostic(e));
  reportRest(result.warnings);
  return 1;
}

export async function fixFromTest(
  path: string,
  testName: string,
  apply: boolean,
  capabilities: RegisteredCapabilities = [],
  author?: string,
): Promise<FixFromTestOutcome> {
  const outcome = await runFixFromTest(path, testName, apply, capabilities, { author });
  printFixFromTest(outcome, testName, path);
  reportWarnings(outcome.warnings);
  return outcome;
}

function printFixFromTest(outcome: FixFromTestOutcome, testName: string, path: string): void {
  if (
    outcome.status !== "compile-blocked" &&
    outcome.compileFixes !== undefined &&
    outcome.compileFixes > 0 &&
    outcome.status !== "compile-remaining" &&
    outcome.status !== "compile-proposed" &&
    !(outcome.status === "write-failed" && outcome.phase === "compile")
  ) {
    console.log(
      verdict(
        `applied ${outcome.compileFixes} compile fix(es) — file now compiles`,
        outcome.warnings,
      ),
    );
    for (const p of outcome.compilePatches ?? []) console.log(`  fix: ${describePatch(p)}`);
  }
  switch (outcome.status) {
    case "no-patch": {
      if (outcome.compileErrors && outcome.compileErrors.length > 0) {
        console.log(
          `(no auto-patch available) — test "${testName}" is blocked by ${outcome.compileErrors.length} compile error(s):`,
        );
        if (outcome.reason) console.log(`  reason: ${outcome.reason}`);
        for (const e of outcome.compileErrors) console.error(formatDiagnostic(e));
        return;
      }
      if (outcome.testRunError) {
        console.error(`could not run tests: ${outcome.testRunError}`);
        if (outcome.reason) console.error(`  reason: ${outcome.reason}`);
        return;
      }
      if (outcome.failingTest) {
        console.log(`(no auto-patch available) for failing test "${testName}":`);
        for (const line of failureLines(outcome.failingTest)) console.log(line);
        if (outcome.reason) console.log(`  reason: ${outcome.reason}`);
        return;
      }
      console.log(`(no auto-patch available) for "${testName}"`);
      if (outcome.reason) console.log(`  reason: ${outcome.reason}`);
      return;
    }
    case "compile-proposed": {
      console.log(`test "${testName}" is blocked by compile errors; proposed fixes (dry-run):`);
      for (const line of proposalLines({
        patches: outcome.compilePatches,
        refused: outcome.refused,
      })) {
        console.log(line);
      }
      return;
    }
    case "compile-blocked": {
      for (const line of refusalLines(outcome.blocked)) console.log(line);
      lockRefusal(outcome.blocked);
      console.log(
        `test "${testName}" is still blocked by ${outcome.compileErrors.length} compile error(s):`,
      );
      for (const e of outcome.compileErrors) console.error(formatDiagnostic(e));
      return;
    }
    case "compile-remaining": {
      const rem = outcome.compileErrors?.length ?? 0;
      console.log(
        `applied ${outcome.compileFixes} compile fix(es) — ${rem} error(s) remain; cannot run "${testName}"`,
      );
      for (const p of outcome.compilePatches ?? []) console.log(`  fix: ${describePatch(p)}`);
      return;
    }
    case "not-found": {
      const have = outcome.availableTests.join(", ") || "none";
      console.error(`no test named "${testName}" (have: ${have})`);
      return;
    }
    case "test-changed": {
      console.log(
        `a section of test "${testName}" was renamed, so it ran with it for the first time, and FAILS:`,
      );
      for (const line of failureLines(outcome.failingTest)) console.log(line);
      console.log("  check what it expects, then run the command again to repair the program");
      return;
    }
    case "already-pass": {
      console.log(verdict(`test "${testName}" passes — nothing to fix`, outcome.warnings));
      return;
    }
    case "proposed": {
      console.log(`proposed fix for "${testName}", with which it passes (dry-run):`);
      console.log(`  ${describePatch(outcome.patch)}`);
      return;
    }
    case "applied": {
      console.log(verdict(`applied fix — test "${testName}" now PASSES`, outcome.warnings));
      console.log(`  ${describePatch(outcome.patch)}`);
      return;
    }
    case "test-blocked": {
      const kept = outcome.compileFixes
        ? "behavioural patch not written (compile fixes kept)"
        : "file left unchanged";
      console.log(`refused fix for "${testName}" — ${kept}:`);
      for (const refused of [outcome, ...outcome.others]) printRefusedTestPatch(refused);
      return;
    }
    case "write-failed": {
      const what = outcome.phase === "compile" ? "compile fix" : "test patch";
      console.error(`could not write ${what} for "${testName}" (${path}): ${outcome.writeError}`);
      return;
    }
    default: {
      const _exhaustive: never = outcome;
      throw new Error(`unhandled FixFromTestOutcome status: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

function printRefusedTestPatch({ patch, blocked: b }: RefusedTestPatch): void {
  console.log(`  ${describePatch(patch)}`);
  console.log(`  reason: ${b.reason}`);
  switch (b.reason) {
    case "introduced":
      for (const e of b.introduced) console.error(formatDiagnostic(e));
      return;
    case "parse-error":
    case "test-runner-threw":
    case "locked":
      console.error(`  ${b.message}`);
      return;
    case "regressed":
      for (const name of b.regressed) {
        console.log(`  would regress: ${name}`);
        const after = b.failingTests.find((t) => t.name === name);
        if (after) for (const line of failureLines(after)) console.log(`  ${line}`);
      }
      return;
    case "still-fails":
      for (const line of failureLines(b.failingTest)) console.log(line);
      return;
  }
}
