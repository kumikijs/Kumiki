import { type Def, type Pos, parseSource, type Token } from "@kumikijs/compiler";
import {
  type Entry,
  homeFile,
  joinLines,
  LAYERS,
  offsetsIn,
  type Store,
  tokenLength,
} from "../store.ts";

/** Where a text is in the file it is in, or a token in its text: from `start` up to `end`. */
export type Span = { start: number; end: number };

/** The tokens of `text`, each with where it is. */
export function tokensIn(text: string): (Span & { token: Token })[] {
  const offsetOf = offsetsIn(text);
  return parseSource(text)
    .tokens.filter((token) => token.kind !== "eof")
    .map((token) => {
      const start = offsetOf(token.pos);
      return { token, start, end: start + tokenLength(text, start, token) };
    });
}

/** The text of a definition, apart from the comments and the lines before its first token and after its last. */
type Parts = { lead: string; own: string; tail: string };

export function partsOf(text: string): Parts {
  const tokens = tokensIn(text);
  const start = tokens[0]?.start ?? 0;
  const end = tokens.at(-1)?.end ?? text.length;
  return { lead: text.slice(0, start), own: text.slice(start, end), tail: text.slice(end) };
}

/**
 * Whether `text` opens with the tokens `<layer> <name>`, as a whole definition does and a body does
 * not. Read as tokens, so a comment between the two does not hide them. `theme` and `motion` lex as
 * names, the other layers as keywords.
 */
export function isWholeDefinition(layer: string, name: string, text: string): boolean {
  const [opening, named] = parseSource(text).tokens;
  return (
    (opening?.kind === "kw" || opening?.kind === "ident") &&
    opening.value === layer &&
    named?.kind === "ident" &&
    named.value === name
  );
}

/** The definition `text` opens with, as `<layer>.<name>`, where a body can start with no such words. */
function opensWith(text: string): string | undefined {
  const [opening, named, third] = parseSource(text).tokens;
  if (opening === undefined || !("value" in opening) || named?.kind !== "ident") return undefined;
  const layer = LAYERS.find((l) => l === opening.value);
  const isOne = opening.kind === "kw" || (third?.kind === "op" && third.value === "=");
  return layer !== undefined && isOne ? `${layer}.${named.value}` : undefined;
}

const HEADER_START: ReadonlyMap<string, RegExp> = new Map([
  ["tile", /^\s*(?:=|[A-Za-z_][A-Za-z0-9_-]*\s*=)/],
  ["type", /^\s*(?:[(=]|tag\s*=)/],
]);

const statesHeader = (layer: string, body: string): boolean =>
  HEADER_START.get(layer)?.test(body) ?? false;

/** What stands between the name of a definition and its body. */
const SEPARATORS: Partial<Record<string, string>> = {
  slot: ":",
  theme: "=",
  motion: "=",
  test: "=",
};

/** What follows the name: nothing before `(` (`fn f(x: Int)`, `type Box(T)`), a space otherwise. */
const afterName = (rest: string): string => `${rest.startsWith("(") ? "" : " "}${rest}`;

export function assemble(layer: string, name: string, body: string): string {
  if (statesHeader(layer, body)) return `${layer} ${name}${afterName(body)}`;
  switch (layer) {
    case "type":
    case "tile":
    case "theme":
    case "motion":
    case "test":
      return `${layer} ${name} = ${body}`;
    case "slot":
      return `slot ${name} : ${body}`;
    case "effect":
      return `effect ${name} ${body}`;
    case "reducer":
      return `reducer ${name} ${body}`;
    case "fn":
      return `fn ${name}${afterName(body)}`;
    case "app":
      return `app ${name}\n${body}`;
    default:
      throw new Error(`Unknown layer "${layer}"`);
  }
}

/** What follows the name in `text`, a whole definition, and the word or sign after the name. */
export function bodyIn(layer: string, text: string): string {
  const [, , first, second] = tokensIn(text);
  const separated = first?.token.kind === "op" && first.token.value === SEPARATORS[layer];
  const start = (separated ? second : first)?.start;
  if (start === undefined) return "";
  // The clauses of an `app` stand under each other, so the first one keeps its indentation.
  const line = text.lastIndexOf("\n", start - 1) + 1;
  const indented = layer === "app" && text.slice(line, start).trim() === "";
  return text.slice(indented ? line : start);
}

/**
 * The text of the definition that `given` is for: `given` itself when it is a whole definition, as
 * `view` prints one, or else its body, after the `header` it goes with where it states none.
 */
export function definitionGiven(
  { layer, name, given }: { layer: string; name: string; given: string },
  verb: string,
  header: () => string,
): string {
  if (isWholeDefinition(layer, name, given)) return given.trim();
  const other = opensWith(given);
  if (other !== undefined) {
    throw new Error(
      `${verb} rejected: the text is the definition of ${other}, not of ${layer}.${name}; nothing was written`,
    );
  }
  // A file ends in a line break, which is no part of the body it holds.
  const body = given.replace(/^\s*\n/, "").trimEnd();
  const stated = !HEADER_START.has(layer) || statesHeader(layer, body);
  return assemble(layer, name, stated ? body : `${header()}${body}`);
}

/** What the log says of a definition written as `text`, which is there where `body` does not give it. */
export function logged(
  layer: string,
  name: string,
  text: string,
): { layer: string; name: string; body: string; text?: string } {
  const { own, tail } = partsOf(text);
  const body = bodyIn(layer, own) + tail;
  return { layer, name, body, ...(assemble(layer, name, body) === text ? {} : { text }) };
}

/** The text an op of the log wrote for a definition. */
export const textLogged = (op: {
  layer: string;
  name: string;
  body: string;
  text?: string;
}): string => op.text ?? assemble(op.layer, op.name, op.body);

/** Where the definition is in its file. */
function spanOf(store: Store, entry: Entry): Span {
  const { charsBefore } = homeFile(store, entry);
  return { start: entry.range.start - charsBefore, end: entry.range.end - charsBefore };
}

/** Whether `at` is where a line of `file` ends: at a line break, or at the end of the file. */
export const endsLine = (file: string, at: number): boolean =>
  at === file.length || file.startsWith("\n", at) || file.startsWith("\r\n", at);

/**
 * Where the file of the definition still holds `text`, which was written for it, comments and empty
 * lines around the definition included. A comment at its end goes up to the end of the line there.
 */
export function standing(store: Store, entry: Entry, text: string): Span | undefined {
  const { text: file } = homeFile(store, entry);
  const own = spanOf(store, entry);
  const held = joinLines(file, [text]);
  const { lead, tail } = partsOf(held);
  const start = own.start - lead.length;
  const end = start + held.length;
  if (start < 0 || !file.startsWith(held, start)) return undefined;
  // `Int = 10` starts with the `Int = 1` that was written, and is another text.
  if (own.end > end || (tail !== "" && !endsLine(file, end))) return undefined;
  return { start, end };
}

const COMMENT = /^[ \t]*#[^\r\n]*/;

/**
 * What `text` takes the place of when it is written for the definition: its tokens, and, where
 * `text` starts or ends in a comment, the ones there now. That is those on the lines right above it,
 * the one at the end of its last line, and what an earlier op, whose end is one of `left`, wrote
 * after it.
 */
export function replacedBy(
  store: Store,
  entry: Entry,
  text: string,
  left: () => string | undefined,
): Span {
  const { text: file, charsBefore } = homeFile(store, entry);
  const { lead, tail } = partsOf(text);
  const span = spanOf(store, entry);
  if (lead !== "") {
    // By place, as `entry` may be of another reading of the same program.
    const before = store.entries.filter(({ range }) => range.end <= entry.range.start).at(-1);
    span.start = commentsAbove(file, span.start, (before?.range.end ?? 0) - charsBefore);
  }
  if (tail !== "") {
    const after = file.slice(span.end);
    const stays = [tail, left()].find((was) => {
      const held = was === undefined ? undefined : joinLines(file, [was]);
      return held && after.startsWith(held) && endsLine(after, held.length);
    });
    const comment = stays === undefined ? COMMENT.exec(after)?.[0] : joinLines(file, [stays]);
    span.end += comment?.length ?? 0;
  }
  return span;
}

/** Where the comment lines right above the line of `start` begin, none of them from before `floor`. */
function commentsAbove(file: string, start: number, floor: number): number {
  // `lastIndexOf` takes a place before the first character for the first one.
  const lineOf = (at: number): number => (at === 0 ? 0 : file.lastIndexOf("\n", at - 1) + 1);
  let line = lineOf(start);
  if (file.slice(line, start).trim() !== "") return start;
  let from = start;
  while (line > 0) {
    line = lineOf(line - 1);
    if (line < floor || !COMMENT.test(file.slice(line))) break;
    from = line;
  }
  return from;
}

/** Where the parser put the right-hand side of a definition that has a header. */
export function rightHandSide(def: Def): Pos | undefined {
  switch (def.kind) {
    case "TileDef":
    case "TypeDef":
      return def.body.pos;
    default:
      return undefined;
  }
}
