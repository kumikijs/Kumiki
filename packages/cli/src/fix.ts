import { type KumikiError, placeOf, type RegisteredCapabilities } from "@kumikijs/compiler";
import { formatDiagnostic } from "./diagnostic.ts";
import { advisoryRepairs, applyFixPlan, type FixApplyResult, planFix } from "./fix/compile.ts";
import { type FixFromTestOutcome, runFixFromTest } from "./fix/from-test.ts";
import type { CompilePatch } from "./fix/patch.ts";
import { failureLines } from "./smoke.ts";
import { plural } from "./text.ts";

export {
  advisoryRepairs,
  applyFixPlan,
  type FixApplyResult,
  type FixPlan,
  type GateVerdict,
  gateComposed,
  planFix,
  planFixes,
  planFixesExplained,
} from "./fix/compile.ts";
export { type FixFromTestOutcome, runFixFromTest, type TestPatchBlock } from "./fix/from-test.ts";
export type { AutoPatch, CompilePatch, PatchAnchor, SkipReason } from "./fix/patch.ts";
export { iterStringLiterals, planTestPatch, planTestPatchExplained } from "./fix/test-patch.ts";

function verdict(headline: string, warnings: KumikiError[]): string {
  return warnings.length > 0 ? `${headline} (${plural(warnings.length)})` : headline;
}

/** Each proposed patch: the diagnostic it answers, and the edit under it. */
function printProposals(patches: CompilePatch[]): void {
  for (const p of patches) {
    console.log(formatDiagnostic(p.diagnostic));
    console.log(`  fix: ${p.description}`);
  }
}

/** The warnings themselves, under whatever verdict or diagnostic list precedes them. */
function reportWarnings(warnings: KumikiError[]): void {
  for (const w of warnings) console.error(formatDiagnostic(w));
}

export function rollbackLine(r: {
  blocked?: FixApplyResult["blocked"];
  regressionBlocked?: boolean;
}): string {
  switch (r.blocked?.reason) {
    case "parse-error":
      return `fixes broke the file: ${r.blocked.message}`;
    case "resolved-none":
      return "(auto-patch rolled back — it resolved none of the reported diagnostics)";
    case "locked":
      // The lock's own message goes to stderr (`lockRefusal`), as the write verbs print it.
      return "(auto-patch rolled back — a definition it changes is locked by another agent)";
    case "introduced": {
      const where = r.blocked.introduced.map((e) => `${e.code}@${placeOf(e.pos)}`).join(", ");
      return `(auto-patch rolled back — the re-check reported ${where}, which it did not before)`;
    }
    default:
      return r.regressionBlocked ? "(auto-patch rolled back)" : "(no auto-patches available)";
  }
}

/** Prints a lock refusal's message on stderr, word for word as the write verbs print it. */
function lockRefusal(blocked: FixApplyResult["blocked"]): void {
  if (blocked?.reason === "locked") console.error(blocked.message);
}

export function fixCmd(
  path: string,
  apply: boolean,
  onlyCode?: string,
  capabilities: RegisteredCapabilities = [],
): number {
  const reportRest = (warnings: KumikiError[]): void => {
    reportWarnings(warnings);
    for (const code of advisoryRepairs(warnings)) {
      if (code !== onlyCode) console.error(`  repair ${code}: kumiki fix ${path} ${code}`);
    }
  };
  if (!apply) {
    const { errors, warnings, targets, patches, skipped } = planFix(path, onlyCode, capabilities);
    const failed = errors.length > 0 ? 1 : 0;
    if (targets.length === 0 && errors.length === 0) {
      console.log(verdict("no errors", warnings));
      reportRest(warnings);
      return 0;
    }
    if (patches.length === 0) {
      console.log("(no auto-patches available)");
      for (const e of errors) console.error(formatDiagnostic(e));
      reportRest(warnings);
      return failed;
    }
    printProposals(patches);
    if (skipped.length > 0) {
      console.log(`(no auto-patch for ${skipped.length} of ${targets.length})`);
      for (const s of skipped) console.error(`${formatDiagnostic(s.diagnostic)} [${s.reason}]`);
    }
    const told = new Set([...patches, ...skipped].map((p) => p.diagnostic));
    if (targets !== errors) for (const e of errors) console.error(formatDiagnostic(e));
    reportRest(warnings.filter((w) => !told.has(w)));
    return failed;
  }
  const result = applyFixPlan(path, onlyCode, capabilities);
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
    console.log(rollbackLine(result));
    lockRefusal(result.blocked);
    for (const e of result.remaining) console.error(formatDiagnostic(e));
    reportRest(result.warnings);
    return 1;
  }
  if (result.remaining.length === 0) {
    console.log(verdict(`applied ${result.applied} fix(es) — file now clean`, result.warnings));
    reportRest(result.warnings);
    return 0;
  }
  console.log(`applied ${result.applied} fix(es) — ${result.remaining.length} error(s) remain`);
  for (const e of result.remaining) console.error(formatDiagnostic(e));
  reportRest(result.warnings);
  return 1;
}

export async function fixFromTest(
  path: string,
  testName: string,
  apply: boolean,
  capabilities: RegisteredCapabilities = [],
): Promise<FixFromTestOutcome> {
  const outcome = await runFixFromTest(path, testName, apply, capabilities);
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
      printProposals(outcome.compilePatches);
      return;
    }
    case "compile-blocked": {
      console.log(rollbackLine({ ...outcome, regressionBlocked: true }));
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
      console.log(`proposed fix for "${testName}" (dry-run):`);
      console.log(`  ${outcome.patch.description}`);
      return;
    }
    case "applied": {
      console.log(verdict(`applied fix — test "${testName}" now PASSES`, outcome.warnings));
      return;
    }
    case "test-blocked": {
      const kept = outcome.compileFixes
        ? "behavioural patch not written (compile fixes kept)"
        : "file left unchanged";
      console.log(`refused fix for "${testName}" — ${kept}:`);
      console.log(`  ${outcome.patch.description}`);
      console.log(`  reason: ${outcome.blocked.reason}`);
      const b = outcome.blocked;
      if (b.reason === "introduced")
        for (const e of b.introduced) console.error(formatDiagnostic(e));
      else if (
        b.reason === "parse-error" ||
        b.reason === "test-runner-threw" ||
        b.reason === "locked"
      )
        console.error(`  ${b.message}`);
      else if (b.reason === "regressed") {
        for (const name of b.regressed) {
          console.log(`  would regress: ${name}`);
          const after = b.failingTests.find((t) => t.name === name);
          if (after) for (const line of failureLines(after)) console.log(`  ${line}`);
        }
      } else if (b.reason === "still-fails")
        for (const line of failureLines(b.failingTest)) console.log(line);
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
