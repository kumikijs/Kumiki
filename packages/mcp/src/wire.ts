import {
  type AutoPatch,
  type FixApplyResult,
  type FixFromTestOutcome,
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
  'Each diagnostic is `{code, kind, message, line, col, severity}`, and in a program of several files also `file`, whose line `line` is; `severity` is `"error"` (the file fails `check`, and `build` too unless only a `strict*` toggle surfaced it) or `"warning"` (advisory: reported, but fails neither). `see`, where there is one, is the place in the spec to read with `kumiki_spec_get`. Some also carry one of the fields naming which repair applies (the one `kumiki_fix` decides by), set only where it applies: `unrendered` on E0129, `accessor` on E0218, `endedScope` or `laterScope` on E0103, `untaggedType` on E0116, `nearestSection` on E0714, `missingArms` on W0232, and `decoder` on W0236; branch on it rather than on the wording of the message. An E0103 may carry `namesInScope` too, the names bound where the undefined one is written.';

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
export function blockedWire(
  b: NonNullable<FixApplyResult["blocked"]> | TestPatchBlock,
): Record<string, unknown> {
  return b.reason === "introduced"
    ? { reason: b.reason, introduced: toDiagnostics(b.introduced) }
    : b;
}

export function serialiseFixFromTest(o: FixFromTestOutcome): Record<string, unknown> {
  const patchWire = (p: AutoPatch) => ({ code: p.code, description: p.description });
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
