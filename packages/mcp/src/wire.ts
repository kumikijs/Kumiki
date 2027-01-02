import {
  type FixBlock,
  type FixFromTestOutcome,
  type PlacedPatch,
  type RefusedRepair,
  type RefusedTestPatch,
  type TestPatchBlock,
  UnreadableLockFileError,
} from "@kumikijs/cli";
import {
  type JsonDiagnostic,
  type KumikiError,
  splitFiles,
  toJsonDiagnostic,
} from "@kumikijs/compiler";
import { CapabilityManifestError } from "@kumikijs/compiler/node";

export type Diagnostic = JsonDiagnostic;

export const DIAGNOSTIC_SHAPE =
  'Each diagnostic is `{code, kind, message, line, col, severity}`, and in a program of several files also `file`, whose line `line` is; `severity` is `"error"` (the file fails `check`, and `build` too unless only a `strict*` toggle surfaced it) or `"warning"` (advisory: reported, but fails neither). Some also carry one of the fields naming which repair applies (the one `kumiki_fix` decides by), set only where it applies: `unrendered` on E0129, `accessor` on E0218, `endedScope` or `laterScope` on E0103, `untaggedType` on E0116, `nearestSection` on E0714, `missingArms` on W0232, `decoder` on W0236, and `didYouMean`, the names a misspelt one may stand for, on any code; branch on it rather than on the wording of the message. An E0103 may carry `namesInScope` too, the names bound where the undefined one is written.';

export type ToolText = { content: { type: "text"; text: string }[] };

export type ToolFailure = ToolText & { isError: true };

export function text(...parts: string[]): ToolText {
  return { content: parts.map((s) => ({ type: "text" as const, text: s })) };
}

export function failed(...parts: string[]): ToolFailure {
  return { ...text(...parts), isError: true };
}

export const RUN_WARNINGS =
  "When the compile it runs first succeeds with warnings, a second content item holds them, `warnings:` followed by a JSON list of diagnostics, whether the run then passed or failed; a warning does not fail it. A compile that fails runs nothing: the result is `isError` and its one item is the `{error: {kind, message}}` envelope, whose message lists every diagnostic, the warnings first.";

// A second item rather than a suffix, so the first stays what the tool answers for a file
// with no warning and a client can use it as it stands: the `includeJs` module, the test report's JSON.
// The label marks where the first item ends for a client that joins the items into one text.
export function withWarnings(head: string, warnings: KumikiError[]): string[] {
  if (warnings.length === 0) return [head];
  return [head, `warnings:\n${json(toDiagnostics(warnings))}`];
}

export function errText(e: unknown): ToolFailure {
  const kind =
    e instanceof CapabilityManifestError
      ? "capability-manifest"
      : e instanceof UnreadableLockFileError
        ? "lock-file"
        : "error";
  const message = e instanceof Error ? e.message : String(e);
  return failed(JSON.stringify({ error: { kind, message } }, null, 2));
}

export function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function toDiagnostics(errors: KumikiError[]): Diagnostic[] {
  return errors.map(toJsonDiagnostic);
}

/** A program's text: of several files, each file's under its path rather than the joined text. */
export function programWire(source: string): string | Record<string, string> {
  const files = splitFiles(source);
  if (files === undefined) return source;
  return Object.fromEntries(files.map(({ path, text }) => [path, text]));
}

/** Each `reason` keeps its own payload, so reading `reason` alone is never misleading. */
export function blockedWire(b: FixBlock | TestPatchBlock): Record<string, unknown> {
  return b.reason === "introduced"
    ? { reason: b.reason, introduced: toDiagnostics(b.introduced) }
    : b;
}

/** What a patch does, and the lines it writes in place of which. */
type PatchWire = Pick<PlacedPatch, "code" | "description" | "changes">;

const patchWire = ({ code, description, changes }: PlacedPatch): PatchWire => ({
  code,
  description,
  changes,
});

/** The patches that are not written, each with why; no `refused` at all where there are none. */
export function refusedList(refused: readonly (RefusedRepair | RefusedTestPatch)[]): {
  refused?: (PatchWire & { blocked: Record<string, unknown> })[];
} {
  if (refused.length === 0) return {};
  return {
    refused: refused.map((r) => ({ ...patchWire(r.patch), blocked: blockedWire(r.blocked) })),
  };
}

export function serialiseFixFromTest(o: FixFromTestOutcome): Record<string, unknown> {
  const base = { ok: o.ok, status: o.status, warnings: toDiagnostics(o.warnings) };
  const withCompileFixes =
    "compileFixes" in o && o.compileFixes !== undefined ? { compileFixes: o.compileFixes } : {};
  switch (o.status) {
    case "no-patch":
      return {
        ...base,
        ...(o.compileErrors ? { compileErrors: toDiagnostics(o.compileErrors) } : {}),
        ...(o.testRunError ? { testRunError: o.testRunError } : {}),
        ...(o.failingTest ? { failingTest: o.failingTest } : {}),
        ...(o.reason ? { reason: o.reason } : {}),
        ...(o.candidates ? { candidates: o.candidates } : {}),
        ...withCompileFixes,
      };
    case "compile-proposed":
      return {
        ...base,
        compileFixes: o.compileFixes,
        compilePatches: o.compilePatches.map(patchWire),
        ...refusedList(o.refused),
      };
    case "compile-blocked":
      return {
        ...base,
        compileErrors: toDiagnostics(o.compileErrors),
        blocked: blockedWire(o.blocked),
      };
    case "compile-remaining":
      return {
        ...base,
        compileFixes: o.compileFixes,
        ...(o.compileErrors ? { compileErrors: toDiagnostics(o.compileErrors) } : {}),
      };
    case "test-changed":
      return { ...base, failingTest: o.failingTest, ...withCompileFixes };
    case "not-found":
      return { ...base, availableTests: o.availableTests, ...withCompileFixes };
    case "already-pass":
      return { ...base, pass: o.pass, ...withCompileFixes };
    case "proposed":
      return { ...base, patch: patchWire(o.patch), ...withCompileFixes };
    case "applied":
      return {
        ...base,
        pass: o.pass,
        patch: patchWire(o.patch),
        regressed: o.regressed,
        ...withCompileFixes,
      };
    case "test-blocked":
      return {
        ...base,
        patch: patchWire(o.patch),
        blocked: blockedWire(o.blocked),
        ...refusedList(o.others),
        ...withCompileFixes,
      };
    case "write-failed":
      return {
        ...base,
        phase: o.phase,
        writeError: o.writeError,
        ...withCompileFixes,
        ...(o.patch ? { patch: patchWire(o.patch) } : {}),
      };
    default: {
      const _exhaustive: never = o;
      throw new Error(`unhandled FixFromTestOutcome status: ${JSON.stringify(_exhaustive)}`);
    }
  }
}
