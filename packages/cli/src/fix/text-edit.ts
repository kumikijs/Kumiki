import type { AppDef, Pos, Program, Token } from "@kumikijs/compiler";
import {
  LexError,
  lex,
  ParseError,
  parse,
  servesNotFound,
  TEXT_ARG_BUILTINS,
} from "@kumikijs/compiler";
import { lineSpan, type Store } from "../store.ts";
import { escapeRegExp } from "../text.ts";

const OPENING = new Set(["(", "[", "{"]);
const CLOSING = new Set([")", "]", "}"]);
const COMMA = new Set([","]);
const EQUALS = new Set(["="]);
const GROUP = new Set(["("]);

/** The plain name at `pos`, or null when it is followed by `.`, `(` or `[`. */
export function identifierAt(store: Store, pos: Pos): string | null {
  const line = store.lines[pos.line - 1];
  if (line === undefined) return null;
  const rest = line.slice(pos.col - 1);
  const m = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(rest);
  if (!m) return null;
  const after = rest.slice(m[0].length);
  if (/^[.([]/.test(after)) return null;
  return m[0];
}

export function replaceAt(text: string, pos: Pos, missing: string, replacement: string): string {
  const span = lineSpan(text, pos.line);
  if (!span) return text;
  const at = span.start + pos.col - 1;
  if (at + missing.length > span.end) return text;
  if (text.slice(at, at + missing.length) !== missing) return text;
  return text.slice(0, at) + replacement + text.slice(at + missing.length);
}

/** Replaces the first whole-word `missing` on `pos`'s line. */
export function replaceOnLine(
  text: string,
  pos: Pos,
  missing: string,
  replacement: string,
): string {
  const span = lineSpan(text, pos.line);
  if (!span) return text;
  const line = text.slice(span.start, span.end);
  const re = new RegExp(`\\b${escapeRegExp(missing)}\\b`);
  const at = line.search(re);
  if (at === -1) return text;
  return (
    text.slice(0, span.start + at) + replacement + text.slice(span.start + at + missing.length)
  );
}

/**
 * Drops the content argument at `pos`, with its comma, from the call of a `link`, `label` or
 * `editable` it is written in. The text stays as it is where no argument `written` that way starts
 * at `pos`.
 */
export function removeContentArg(text: string, pos: Pos, written: "text=" | "positional"): string {
  const offset = (t: Token): number => (lineSpan(text, t.pos.line)?.start ?? 0) + t.pos.col - 1;
  let tokens: Token[];
  try {
    tokens = lex(text);
  } catch {
    return text;
  }
  const isOp = (t: Token | undefined, among: ReadonlySet<string>): boolean =>
    t?.kind === "op" && among.has(t.value);
  const at = tokens.findIndex((t) => t.pos.line === pos.line && t.pos.col === pos.col);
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
  if (isOp(right, COMMA)) {
    // `dropped, next` → `next`, keeping whatever precedes the argument.
    const gap = /^[ \t]*/.exec(text.slice(offset(right) + 1))?.[0].length ?? 0;
    return text.slice(0, offset(first)) + text.slice(offset(right) + 1 + gap);
  }
  const valueEnd = text.slice(0, offset(right)).trimEnd().length;
  return text.slice(0, offset(isOp(left, COMMA) ? left : first)) + text.slice(valueEnd);
}

/** Appends `entry` to the app's `caps` or `routes` list; null when it cannot or need not. */
function appendToAppClause(
  text: string,
  field: "caps" | "routes",
  entry: string,
  present: (app: AppDef) => boolean,
): string | null {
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
  if (app?.kind !== "AppDef" || present(app)) return null;
  const tokenAt = (p: Pos): number =>
    tokens.findIndex((t) => t.pos.line === p.line && t.pos.col === p.col);
  const next = program.defs[index + 1];
  const from = tokenAt(app.pos);
  const to = next ? tokenAt(next.pos) : tokens.length - 1;
  if (from === -1 || to === -1) return null;
  let open = -1;
  let depth = 0;
  for (let i = from; i < to; i++) {
    const t = tokens[i]!;
    if (t.kind === "op" && OPENING.has(t.value)) depth += 1;
    else if (t.kind === "op" && CLOSING.has(t.value)) depth -= 1;
    else if (depth === 0 && t.kind === "ident" && t.value === field) {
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
  const line = lineSpan(text, last.pos.line);
  if (last.kind === "eof" || !line) return null;
  const start = line.start + last.pos.col - 1;
  const empty = close - 1 === open;
  const at = start + (empty ? 1 : tokenLength(text, last, start));
  return `${text.slice(0, at)}${empty ? entry : `, ${entry}`}${text.slice(at)}`;
}

export function appendAppCap(text: string, cap: string): string | null {
  return appendToAppClause(text, "caps", cap, (app) => app.caps.includes(cap));
}

export function append404Route(text: string): string | null {
  return appendToAppClause(text, "routes", `"/404" -> NotFound`, (app) =>
    servesNotFound(app.routes),
  );
}

/** The source length of one token: a string's is read back from its quotes. */
export function tokenLength(
  source: string,
  t: Exclude<Token, { kind: "eof" }>,
  start: number,
): number {
  if (t.kind === "num") return t.raw.length;
  if (t.kind !== "str") return t.value.length;
  let i = start + 1;
  while (i < source.length && source[i] !== '"') i += source[i] === "\\" ? 2 : 1;
  return i + 1 - start;
}
