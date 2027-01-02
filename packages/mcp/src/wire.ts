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
export const withWarnings = (head: string, warnings: KumikiError[]): string[] => [
  head,
  ...warningItems(warnings),
];

export function warningItems(warnings: KumikiError[]): string[] {
  if (warnings.length === 0) return [];
  const [list, ...leftOut] = diagnosticList(toDiagnostics(warnings), ANSWER_LIMIT / 4);
  return [`warnings:\n${list}`, ...leftOut];
}

/** The diagnostics as a JSON list, and when it has no room for some, an item that says so. */
export function diagnosticList(
  all: Diagnostic[],
  room: number = ANSWER_LIMIT,
): [list: string, ...leftOut: string[]] {
  const whole = json(all);
  if (whole.length <= room) return [whole];
  const isError = (d: Diagnostic): boolean => d.severity === "error";
  // The errors first, as a list of warnings alone would say that there are none.
  const ranked = [...all.filter(isError), ...all.filter((d) => !isError(d))];
  const shown = ranked.slice(
    0,
    fitting(
      ranked.map((d) => json([d])),
      { room },
    ),
  );
  const left = ranked.slice(shown.length);
  return [
    json(shown),
    `left out: ${left.length} of ${all.length} diagnostics, ${left.filter(isError).length} of them errors. Repair some of the others, then call again.`,
  ];
}

export function errText(e: unknown): ToolFailure {
  const kind =
    e instanceof CapabilityManifestError
      ? "capability-manifest"
      : e instanceof UnreadableLockFileError
        ? "lock-file"
        : "error";
  // Each line break takes four more characters in the JSON.
  const message = withinLimit(e instanceof Error ? e.message : String(e), 4);
  return failed(JSON.stringify({ error: { kind, message } }, null, 2));
}

/** A text with a line for each of many errors, without those an answer has no room for. */
export function withinLimit(message: string, gap = 1): string {
  const lines = message.split("\n");
  const shown = fitting(lines, { gap });
  if (shown === lines.length) return message;
  const left = lines.length - shown;
  return [...lines.slice(0, shown), `left out: ${left} of ${lines.length} lines.`].join("\n");
}

export function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** The most characters of an answer about a program, which an agent holds beside its work. */
export const ANSWER_LIMIT = 32_000;

/** Kept free of `ANSWER_LIMIT`, for the item that says what is left out. */
const NOTE_ROOM = 1_000;

/** The rows from number `from` on that fit in an answer, and then how many more there are. */
export function rowsAnswer(
  rows: readonly string[],
  { from = 1, noun, orElse }: { from?: number | undefined; noun: string; orElse?: string },
): ToolText {
  const count = fitting(rows.slice(from - 1));
  const next = from + count;
  const left = rows.length - next + 1;
  const shown = rows.slice(from - 1, next - 1).join("\n");
  if (left <= 0) return text(shown || `(no ${noun} from number ${from}: there are ${rows.length})`);
  const how = `Call again with from: ${next}${orElse === undefined ? "" : `, or ${orElse}`}.`;
  return text(shown, `left out: ${left} of ${rows.length} ${noun}. ${how}`);
}

/** How many of `rows`, from the first, fit in an answer with `gap` more characters each. */
export function fitting(
  rows: readonly string[],
  { gap = 1, room = ANSWER_LIMIT }: { gap?: number; room?: number } = {},
): number {
  let left = Math.max(room - NOTE_ROOM, NOTE_ROOM);
  const at = rows.findIndex((row) => {
    left -= row.length + gap;
    return left < 0;
  });
  return at === -1 ? rows.length : Math.max(at, 1);
}

/** Where in an answer's JSON a list is, such as `blocked.introduced`. */
type Path = string;

/**
 * `record` as JSON, its longest lists cut from the end as far as it takes to fit in `room`.
 * `leftOut` then says how many of which list are missing: `{"remaining": 120}`.
 */
export function boundedJson(record: Record<string, unknown>, room: number = ANSWER_LIMIT): string {
  const whole = json(record);
  if (whole.length <= room) return whole;
  const cut = structuredClone(record);
  const leftOut: Record<Path, number> = {};
  for (;;) {
    const answer = json({ ...cut, leftOut });
    const lists = listsIn(cut);
    // A list of one is left whole while one within that item can be cut.
    const several = lists.filter((l) => l.items.length > 1);
    const longest = (several.length > 0 ? several : lists).reduce<List | undefined>(
      (a, b) => (a === undefined || b.size > a.size ? b : a),
      undefined,
    );
    if (answer.length <= room || longest === undefined) return answer;
    const { path, items } = longest;
    const { length } = items;
    // Down to half at most: another list may be the longest by then.
    for (let over = answer.length - room; over > 0 && items.length * 2 >= length; ) {
      over -= json(items.pop()).length;
    }
    leftOut[path] = (leftOut[path] ?? 0) + length - items.length;
  }
}

type List = { path: Path; items: unknown[]; size: number };

/** The lists of records in `value`, at any depth, that still hold some. */
function listsIn(value: unknown, path: Path = ""): List[] {
  if (typeof value !== "object" || value === null) return [];
  const within = Object.entries(value).flatMap(([key, v]) =>
    listsIn(v, path === "" ? key : `${path}.${key}`),
  );
  const isList = Array.isArray(value) && typeof value[0] === "object";
  return isList ? [{ path, items: value, size: json(value).length }, ...within] : within;
}

export function toDiagnostics(errors: KumikiError[]): Diagnostic[] {
  return errors.map(toJsonDiagnostic);
}

/** A program's text: of several files, each file's under its path rather than the joined text. */
function programWire(source: string): string | Record<string, string> {
  const files = splitFiles(source);
  if (files === undefined) return source;
  return Object.fromEntries(files.map(({ path, text }) => [path, text]));
}

/** What a repair tool answers, with the whole text of the program before and after when `source` is asked for. */
export function repairJson(
  record: Record<string, unknown>,
  source: { before: string; after: string } | undefined,
): string {
  if (source === undefined) return boundedJson(record);
  const texts = { before: programWire(source.before), after: programWire(source.after) };
  return boundedJson({ ...record, ...texts }, ANSWER_LIMIT + json(texts).length);
}

/** Each `reason` keeps its own payload, so reading `reason` alone is never misleading. */
export function blockedWire(b: FixBlock | TestPatchBlock): Record<string, unknown> {
  return b.reason === "introduced"
    ? { reason: b.reason, introduced: toDiagnostics(b.introduced) }
    : b;
}

/** What a patch does, and the lines it writes in place of which. */
type PatchWire = Pick<PlacedPatch, "code" | "description" | "changes">;

export const patchWire = ({ code, description, changes }: PlacedPatch): PatchWire => ({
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
  const withCompileFixes = {
    ...("compileFixes" in o && o.compileFixes !== undefined
      ? { compileFixes: o.compileFixes }
      : {}),
    ...(o.compilePatches ? { compilePatches: o.compilePatches.map(patchWire) } : {}),
  };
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
        ...withCompileFixes,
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
        ...withCompileFixes,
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
