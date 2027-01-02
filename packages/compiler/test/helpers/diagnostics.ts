import {
  check,
  compile,
  type KumikiError,
  lex,
  parse,
  parseFailure,
  parseSource,
} from "@kumikijs/compiler";

export type CheckOptions = Parameters<typeof check>[1];

/** A diagnostic at its position; `kind` only when {@link locatedOf} is asked for it. */
export type Located = { code: string; kind?: string; message: string; line: number; col: number };

/** A diagnostic with the source text from its position to the end of that line. */
export type Pointed = { code: string; message: string; text: string };

export const checkSource = (src: string, opts?: CheckOptions): KumikiError[] =>
  check(parseSource(src).program, opts);

export const codesOf = (src: string, opts?: CheckOptions): string[] =>
  checkSource(src, opts).map((e) => e.code);

export const errorsOf = (src: string): KumikiError[] =>
  checkSource(src).filter((e) => e.severity !== "warning");

export const errorCodesOf = (src: string): string[] => errorsOf(src).map((e) => e.code);

/** Each diagnostic as `"<code> <line>:<col> <message>"`. */
export const locatedSummariesOf = (src: string): string[] =>
  checkSource(src).map((e) => `${e.code} ${e.pos.line}:${e.pos.col} ${e.message}`);

/** E0231's message for a program's own definition of `name`, which already means `meaning`. */
export const reservedTypeNameMessage = (name: string, meaning = "the standard library's"): string =>
  `Type "${name}" collides with ${meaning} ${name}; uses of it never see this type`;

/** E0234's message for a program's own `effect` under the standard effect `name`. */
export const reservedEffectNameMessage = (name: string): string =>
  `Effect "${name}" collides with the built-in effect ${name}; emits of it never run this effect`;

/** E0240's message, for a record field written under the name the runtime marks a variant with. */
export const reservedFieldNameMessage =
  'Record field "_tag" is reserved: the runtime marks a variant with a field of that name, so a record that has one is read as a variant. Name the field something else — "tag"';

/** E0235's message, for a `null` written where an expression goes. */
export const nullValueMessage =
  "`null` is not a value — Kumiki has no null. Where a value may be absent, declare Option(T) and write None for no value, Some(x) for one";

/** E0236's message, for a tile as `builtin`'s content, where `shown` is that builtin showing a value. */
export const tileAsContentMessage = (builtin: string, shown: string): string =>
  `A tile is not a value: ${builtin} shows a value as its content, so this tile is never ` +
  `rendered. Write the tile as a child of a container — \`column(when(c, …))\` — or show a ` +
  `value — \`${shown}\``;

/** E0128's message for a value as a positional argument of the container `builtin`. */
export const valueAsChildMessage = (builtin: string): string =>
  `A value is not a tile: ${builtin} renders a positional argument only when it is a tile, so ` +
  "this one renders nothing. Show the value with a tile — `text(…)`";

/** E0128's message for a call or a `let` as a positional argument of the container `builtin`. */
export const callOrLetAsChildMessage = (builtin: string): string =>
  `${valueAsChildMessage(builtin)} — or write it where it is used, a \`fn\` call as ` +
  "`Card(f())` and a `let`'s value in place of its name";

/** E0128's message for a value where `place` — an arm, a tile's body, a tile-test's `expect` — has to be a tile. */
export const valueInPlaceMessage = (place: string): string =>
  `A value is not a tile: ${place} has to be a tile. Show the value with a tile — \`text(…)\``;

/** E0201's message, for a tile written as `tile`'s named argument `name`. */
export const tileAsPropMessage = (tile: string, name: string): string =>
  `Named argument "${name}" on tile "${tile}" is a prop, and a prop's value cannot be a tile — ` +
  `nothing renders it. Write the tile as a positional child of a container — ` +
  `\`column(when(c, …))\` — or pass a value — \`${tile}(${name}=…)\``;

/**
 * E0201's message, for argument `i` (1-based) of refinement `pred`, written as `raw` with a point
 * where it stands for an `Int`; `over` says how the refinement comes to be over `Int`.
 */
export const intBoundWithPointMessage = (
  i: number,
  pred: string,
  raw: string,
  over = "it is written over Int",
): string =>
  `Expected Int but got Float: argument ${i} of refinement "${pred}" is ${raw}, written with a point, but ${over}`;

/** The message of the one diagnostic `src` reports under `code`; none, or more than one, throws. */
export function soleMessageOf(code: string, src: string, opts?: CheckOptions): string {
  const found = checkSource(src, opts).filter((e) => e.code === code);
  const [only] = found;
  if (only === undefined || found.length > 1) {
    const messages = found.map((e) => e.message).join(" | ");
    throw new Error(`expected one ${code}, got ${found.length}: ${messages}`);
  }
  return only.message;
}

/** Each diagnostic as `"<code> <message>"`. */
export const summariesOf = (src: string): string[] =>
  checkSource(src).map((e) => `${e.code} ${e.message}`);

/** What `build` refuses `src` with, each as `"<code> <message>"`; empty when it builds. */
export function builtSummariesOf(src: string): string[] {
  const r = compile(src, { runtimeSpecifier: "./runtime.js" });
  return r.kind === "fail" ? r.errors.map((e) => `${e.code} ${e.message}`) : [];
}

export const messagesOf = (src: string, { warnings = true } = {}): string[] =>
  (warnings ? checkSource(src) : errorsOf(src)).map((e) => e.message).sort();

export function locatedOf(src: string, { warnings = true, kind = false } = {}): Located[] {
  return (warnings ? checkSource(src) : errorsOf(src)).map((e) => ({
    code: e.code,
    ...(kind ? { kind: e.kind } : {}),
    message: e.message,
    line: e.pos.line,
    col: e.pos.col,
  }));
}

/** The text at a 1-based position, to the end of its line, so a position is read rather than counted. */
export function textAt(source: string, at: { line: number; col: number }): string {
  return (source.split("\n")[at.line - 1] ?? "").slice(at.col - 1);
}

/** The errors of `src`, each as its code and the source text it was reported at. */
export const pointedCodesOf = (src: string): Pick<Pointed, "code" | "text">[] =>
  errorsOf(src).map((e) => ({ code: e.code, text: textAt(src, e.pos) }));

/** Where `needle` first occurs, as the 1-based line/col diagnostics use. */
export function posOf(source: string, needle: string): { line: number; col: number } {
  const idx = source.indexOf(needle);
  if (idx < 0) throw new Error(`"${needle}" does not occur in the source`);
  const before = source.slice(0, idx).split("\n");
  return { line: before.length, col: (before[before.length - 1] ?? "").length + 1 };
}

/** The errors of `src`, each pointing at the source text it was reported at. */
export const pointedErrorsOf = (src: string): Pointed[] =>
  errorsOf(src).map((e) => ({ code: e.code, message: e.message, text: textAt(src, e.pos) }));

/**
 * What parsing `src` throws, as its message without the position it starts with and the source text
 * from that position, or `undefined` when `src` parses.
 */
export function pointedParseErrorOf(src: string): Omit<Pointed, "code"> | undefined {
  try {
    parse(lex(src));
    return undefined;
  } catch (e) {
    const failure = parseFailure(e);
    return {
      message: failure.message.replace(/^Parse error at \d+:\d+: /, ""),
      text: textAt(src, failure.pos),
    };
  }
}

/** As {@link pointedErrorsOf}, warnings included. */
export const pointedDiagnosticsOf = (src: string, opts?: CheckOptions): Pointed[] =>
  checkSource(src, opts).map((e) => ({
    code: e.code,
    message: e.message,
    text: textAt(src, e.pos),
  }));

/** E0227's message, for a value match on `type` that has no arm for `values`. */
export const nonExhaustiveMessage = (type: string, values: string): string =>
  `This match on "${type}" has no arm for ${values}, and a match used as a value has to evaluate ` +
  "to one of its arms. Add the missing arms, or end with `_ -> …`";

/** E0201's message, on a branch, item or entry that shares no type with the `before` before it. */
export function apartMessage(
  expected: string,
  actual: string,
  part: "arm" | "branch" | "item" | "key" | "value",
  before = 1,
): string {
  const parts = part === "branch" ? "branches" : `${part}s`;
  return (
    `Expected ${expected}, the type of the ${before === 1 ? part : parts} before it, ` +
    `but got ${actual}: where no type is declared, ${parts} share one`
  );
}

/** W0232's message, for a statement or tile match on `type` that has no arm for `values`. */
export const partialMatchMessage = (
  form: "statement" | "tile",
  type: string,
  values: string,
): string => {
  const [does, onPurpose] =
    form === "statement"
      ? ["runs nothing for it", "do nothing"]
      : ["shows nothing for it", "show nothing"];
  return (
    `This match on "${type}" has no arm for ${values}, and ${does}. Add the missing arms, or end ` +
    `with \`_ -> ()\` to ${onPurpose} on purpose`
  );
};
