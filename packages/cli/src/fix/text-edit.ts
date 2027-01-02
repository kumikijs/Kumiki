import type { Pos, Program, Token } from "@kumikijs/compiler";
import { LexError, lex, ParseError, parse, TEXT_ARG_BUILTINS } from "@kumikijs/compiler";
import { lineBreakOf, lineSpan, type Store, tokenLength } from "../store.ts";

const OPENING = new Set(["(", "[", "{"]);
const CLOSING = new Set([")", "]", "}"]);
const COMMA = new Set([","]);
const EQUALS = new Set(["="]);
const GROUP = new Set(["("]);

// The lexer ends a name before a `-` that no more of it follows.
const WORD = /^[A-Za-z_](?:[A-Za-z0-9_]|-(?=[A-Za-z0-9_-]))*/;
const GOES_ON = /^(?:[A-Za-z0-9_]|-[A-Za-z0-9_-])/;

/** The name at `pos`, or null where none starts there. */
export function wordAt(store: Store, pos: Pos): string | null {
  return WORD.exec(store.lines[pos.line - 1]?.slice(pos.col - 1) ?? "")?.[0] ?? null;
}

/** The plain name at `pos`, or null when it is followed by `.`, `(` or `[`. */
export function identifierAt(store: Store, pos: Pos): string | null {
  const word = wordAt(store, pos);
  const after = store.lines[pos.line - 1]?.[pos.col - 1 + (word?.length ?? 0)] ?? "";
  return word === null || /[.([]/.test(after) ? null : word;
}

/** Whether the whole word at `pos` is `name`, which a dot may qualify. */
export function isNameAt(store: Store, pos: Pos, name: string): boolean {
  const rest = store.lines[pos.line - 1]?.slice(pos.col - 1);
  return rest?.startsWith(name) === true && !GOES_ON.test(rest.slice(name.length));
}

export function replaceAt(text: string, pos: Pos, missing: string, replacement: string): string {
  const span = lineSpan(text, pos.line);
  if (!span) return text;
  const at = span.start + pos.col - 1;
  if (at + missing.length > span.end) return text;
  if (text.slice(at, at + missing.length) !== missing) return text;
  return text.slice(0, at) + replacement + text.slice(at + missing.length);
}

/**
 * Drops the content argument at `pos`, with its comma, from the call of a `link`, `label` or
 * `editable` it is written in. The text stays as it is where no argument `written` that way starts
 * at `pos`.
 */
export function removeContentArg(text: string, pos: Pos, written: "text=" | "positional"): string {
  const offset = (t: Token): number => offsetOf(text, t);
  const tokens = lexed(text);
  const isOp = (t: Token | undefined, among: ReadonlySet<string>): boolean =>
    t?.kind === "op" && among.has(t.value);
  const at = indexAt(tokens, pos);
  const enclosing: number[] = [];
  for (const [i, t] of tokens.slice(0, Math.max(at, 0)).entries()) {
    if (isOp(t, OPENING)) enclosing.push(i);
    else if (isOp(t, CLOSING)) enclosing.pop();
  }
  const open = enclosing
    .filter((i) => {
      const callee = tokens[i - 1];
      return callee?.kind === "ident" && TEXT_ARG_BUILTINS.has(callee.value);
    })
    .at(-1);
  if (open === undefined) return text;
  // The `(` or `,` before the argument, and the `,` or `)` after it.
  let before = open;
  let after = open;
  let depth = 0;
  while (after <= at) {
    before = after;
    do {
      after += 1;
      const t = tokens[after];
      if (t === undefined) return text;
      if (isOp(t, OPENING)) depth += 1;
      else if (isOp(t, CLOSING)) depth -= 1;
    } while (depth > 0 || (depth === 0 && !isOp(tokens[after], COMMA)));
  }
  const [left, first, right] = [tokens[before], tokens[before + 1], tokens[after]];
  if (!left || !first || !right) return text;
  const named = isOp(tokens[before + 2], EQUALS);
  if (named !== (written === "text=")) return text;
  if (named && !("value" in first && first.value === "text")) return text;
  // An expression in parentheses is positioned inside them.
  if (!tokens.slice(before + 1, at).every((t) => isOp(t, GROUP))) return text;
  const isLast = isOp(right, COMMA) && isOp(tokens[after + 1], CLOSING);
  if (isLast && isOp(left, COMMA)) {
    // `kept, dropped,` → `kept,`
    return text.slice(0, offset(left)) + text.slice(offset(right));
  }
  if (isOp(right, COMMA)) {
    // `dropped, next` → `next`, keeping whatever precedes the argument.
    const gap = /^[ \t]*/.exec(text.slice(offset(right) + 1))?.[0].length ?? 0;
    return text.slice(0, offset(first)) + text.slice(offset(right) + 1 + gap);
  }
  const valueEnd = text.slice(0, offset(right)).trimEnd().length;
  return text.slice(0, offset(isOp(left, COMMA) ? left : first)) + text.slice(valueEnd);
}

/**
 * Writes `arms` above the first arm of the `match` at `pos`, which no arm of a `match` nested in
 * it can take. Each has a line of its own where the first arm has one.
 */
export function addFirstArms(text: string, pos: Pos, arms: readonly string[]): string {
  const tokens = lexed(text);
  const isKw = (t: Token, value: string): boolean => t.kind === "kw" && t.value === value;
  let at = indexAt(tokens, pos);
  if (at === -1 || !isKw(tokens[at]!, "match")) return text;
  // The scrutinee may hold matches of its own, each with its `with`.
  for (let open = 0; at < tokens.length; at++) {
    if (isKw(tokens[at]!, "match")) open += 1;
    else if (isKw(tokens[at]!, "with") && --open === 0) break;
  }
  const first = tokens[at + 1];
  const line = first && lineSpan(text, first.pos.line);
  if (first?.kind !== "op" || first.value !== "|" || !line) return text;
  const start = line.start + first.pos.col - 1;
  const indent = text.slice(line.start, start);
  const between = indent.trim() === "" ? `${lineBreakOf(text)}${indent}` : " ";
  return text.slice(0, start) + arms.map((arm) => arm + between).join("") + text.slice(start);
}

const BRACKETS = { statement: ["{ ", " }"], value: ["(", ")"] } as const;

/**
 * Closes the match of `form` at `pos` off before the arm whose pattern is at `arm`, so that the arm
 * is the one around it's.
 */
export function closeOffMatch(
  text: string,
  { pos, form }: { readonly pos: Pos; readonly form: keyof typeof BRACKETS },
  arm: Pos,
): string {
  const tokens = lexed(text);
  const first = tokens[indexAt(tokens, pos)];
  // The last token of the arm before, which the `|` of this one follows.
  const last = tokens[indexAt(tokens, arm) - 2];
  if (first?.kind !== "kw" || first.value !== "match" || !last) return text;
  return bracketed(text, first, last, BRACKETS[form]);
}

/**
 * Puts a body without braces in them, up to the statement or the `else` at `pos`, which it has
 * `bodyTokens` tokens before. A body on lines of its own keeps them, with the `}` on one below.
 */
export function endBodyBefore(text: string, pos: Pos, bodyTokens: number): string {
  const tokens = lexed(text);
  const next = indexAt(tokens, pos);
  const first = tokens[next - bodyTokens];
  const opener = tokens[next - bodyTokens - 1];
  const last = tokens
    .slice(0, Math.max(next, 0))
    .filter((t) => t.kind !== "op" || t.value !== ";")
    .at(-1);
  if (!first || !opener || !last) return text;
  if (first.pos.line === opener.pos.line) return bracketed(text, first, last, BRACKETS.statement);
  const [above, below] = [lineSpan(text, opener.pos.line), lineSpan(text, last.pos.line)];
  if (!above || !below) return text;
  const indent = /^[ \t]*/.exec(text.slice(above.start))?.[0] ?? "";
  const open = endOf(text, opener);
  const close = `${lineBreakOf(text)}${indent}}`;
  return `${text.slice(0, open)} {${text.slice(open, below.end)}${close}${text.slice(below.end)}`;
}

/** The tokens of `text`, none where it does not lex. */
function lexed(text: string): Token[] {
  try {
    return lex(text);
  } catch {
    return [];
  }
}

function indexAt(tokens: readonly Token[], at: Pos): number {
  return tokens.findIndex((t) => t.pos.line === at.line && t.pos.col === at.col);
}

/** Where `t`, one of the tokens of `text`, starts in it. */
function offsetOf(text: string, t: Token): number {
  return (lineSpan(text, t.pos.line)?.start ?? 0) + t.pos.col - 1;
}

function endOf(text: string, t: Token): number {
  const start = offsetOf(text, t);
  return start + tokenLength(text, start, t);
}

/** `text` with the tokens from `first` to `last` between the two `brackets`. */
function bracketed(
  text: string,
  first: Token,
  last: Token,
  [open, close]: readonly [string, string],
): string {
  const [start, end] = [offsetOf(text, first), endOf(text, last)];
  return text.slice(0, start) + open + text.slice(start, end) + close + text.slice(end);
}

/**
 * Writes `field` after the last one of the record literal at `pos`, on a line of its own where the
 * last one has one.
 */
export function addLastField(text: string, pos: Pos, field: string): string {
  const tokens = lexed(text);
  const isOp = (t: Token, among: ReadonlySet<string>) => t.kind === "op" && among.has(t.value);
  const open = indexAt(tokens, pos);
  let last = open;
  let close = open;
  for (let depth = 0; close < tokens.length; close++) {
    const t = tokens[close]!;
    if (isOp(t, CLOSING) && --depth === 0) break;
    if (isOp(t, OPENING)) depth += 1;
    const next = tokens[close + 1];
    if (depth !== 1 || (next && isOp(next, CLOSING))) continue;
    if (close === open || isOp(t, COMMA)) last = close + 1;
  }
  const [first, end] = [tokens[last], tokens[close - 1]];
  if (!first || !end || end.kind === "eof" || open === -1 || close - open < 2) return text;
  const line = lineSpan(text, first.pos.line);
  if (!line) return text;
  const indent = text.slice(line.start, line.start + first.pos.col - 1);
  const between = indent.trim() === "" ? `${lineBreakOf(text)}${indent}` : " ";
  const at = endOf(text, end);
  const added = isOp(end, COMMA) ? `${between}${field},` : `,${between}${field}`;
  return text.slice(0, at) + added + text.slice(at);
}

/** Appends `cap` to the app's `caps` list; null when it cannot or need not. */
export function appendAppCap(text: string, cap: string): string | null {
  let tokens: Token[];
  let program: Program;
  try {
    tokens = lex(text);
    program = parse(tokens);
  } catch (e) {
    if (e instanceof LexError || e instanceof ParseError) return null;
    throw e;
  }
  const index = program.defs.findIndex((d) => d.kind === "AppDef");
  const app = program.defs[index];
  if (app?.kind !== "AppDef" || app.caps.includes(cap)) return null;
  const next = program.defs[index + 1];
  const from = indexAt(tokens, app.pos);
  const to = next ? indexAt(tokens, next.pos) : tokens.length - 1;
  if (from === -1 || to === -1) return null;
  let open = -1;
  let depth = 0;
  for (let i = from; i < to; i++) {
    const t = tokens[i]!;
    if (t.kind === "op" && OPENING.has(t.value)) depth += 1;
    else if (t.kind === "op" && CLOSING.has(t.value)) depth -= 1;
    else if (depth === 0 && t.kind === "ident" && t.value === "caps") {
      const eq = tokens[i + 1];
      if (eq?.kind === "op" && eq.value === "=") open = i + 2;
    }
  }
  if (open === -1) return null;
  // The bracket that closes it. The text parsed, so there is one.
  let close = open + 1;
  for (depth = 0; close < tokens.length; close++) {
    const t = tokens[close]!;
    if (t.kind !== "op") continue;
    if (OPENING.has(t.value)) depth += 1;
    else if (CLOSING.has(t.value)) {
      if (depth === 0) break;
      depth -= 1;
    }
  }
  const last = tokens[close - 1]!;
  if (last.kind === "eof") return null;
  const empty = close - 1 === open;
  const at = endOf(text, last);
  const added = last.kind === "op" && COMMA.has(last.value) ? ` ${cap},` : `, ${cap}`;
  return `${text.slice(0, at)}${empty ? cap : added}${text.slice(at)}`;
}
