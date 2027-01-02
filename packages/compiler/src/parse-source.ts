import type { Pos, Program, Token, UnreadDef } from "./ast.ts";
import { lex, lexAround } from "./lexer.ts";
import { continuesDefinition, definitionWordOf, nextDefinition, wordOf } from "./mistakes.ts";
import { Parser } from "./parser/definitions.ts";
import { ParseError } from "./parser/token-stream.ts";
import { described, parse } from "./parser.ts";
import { SourceError } from "./source-error.ts";
import { isReservedTypeName } from "./stdlib-types.ts";
import { valueNames } from "./symbols.ts";

export type ParsedSource = { program: Program; tokens: Token[] };

/**
 * The program `source` is, with each definition that does not parse left out and told of in
 * `unread`. `lex` and `parse` throw at the first error instead.
 */
export function parseSource(source: string): ParsedSource {
  try {
    const tokens = lex(source);
    return { program: parse(tokens), tokens };
  } catch (e) {
    if (e instanceof SourceError) return readAround(source, e);
    throw e;
  }
}

/** Reads what it can of a source that `first` is an error of. */
function readAround(source: string, first: SourceError): ParsedSource {
  const { tokens, errors } = lexAround(source);
  let read = readDefinitions(tokens, new Set());
  if (read.calledNames.size > 0) {
    const values = valueNames({ kind: "Program", defs: read.defs });
    if ([...read.calledNames].some((name) => values.has(name))) {
      read = readDefinitions(tokens, values);
    }
  }
  const own = errors.filter(({ pos }) => !read.skipped.some((s) => isIn(pos, s)));
  const found = [...own, ...read.unread.map((d) => d.error)].sort((a, b) =>
    comparePos(a.pos, b.pos),
  );
  const unread = { errors: found.length > 0 ? found : [first], defs: read.unread };
  return { program: { kind: "Program", defs: read.defs, unread }, tokens };
}

/** From where one starts to before the other does. */
type Stretch = { from: Pos; to: Pos };

const comparePos = (a: Pos, b: Pos): number => a.line - b.line || a.col - b.col;

const isIn = (pos: Pos, { from, to }: Stretch): boolean =>
  comparePos(from, pos) <= 0 && comparePos(pos, to) < 0;

type Definitions = {
  defs: Program["defs"];
  unread: UnreadDef[];
  /** What is not read of each of `unread`, where nothing more is said to be wrong. */
  skipped: Stretch[];
  calledNames: ReadonlySet<string>;
};

function readDefinitions(tokens: Token[], values: ReadonlySet<string>): Definitions {
  const parser = new Parser(tokens, values);
  const defs: Program["defs"] = [];
  const unread: UnreadDef[] = [];
  const skipped: Stretch[] = [];
  let before: number | undefined;
  while (true) {
    try {
      const def = parser.nextDef();
      if (def === undefined) break;
      defs.push(def);
      before = parser.start;
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      const at = tokens.findIndex((t) => t.pos === e.pos);
      let { start } = parser;
      if (before !== undefined && at === start && continuesDefinition(tokens, before, start)) {
        defs.pop();
        start = before;
      }
      const end = nextDefinition(tokens, start, Math.max(at, parser.start + 1));
      const own = tokens.slice(start, end);
      const bad = own.find((t) => t.kind === "bad");
      const isBad = bad !== undefined && tokens.indexOf(bad) <= at;
      unread.push(unreadDef(own, isBad ? bad.error : described(e, tokens)));
      skipped.push({ from: e.pos, to: tokens[end]!.pos });
      before = undefined;
      parser.resumeAt(end);
    }
  }
  return { defs, unread, skipped, calledNames: parser.calledNames };
}

function unreadDef(tokens: readonly Token[], error: SourceError): UnreadDef {
  const layer = definitionWordOf(tokens[0]);
  const name = layer === undefined ? undefined : wordOf(tokens[1]);
  return {
    ...(layer === undefined ? {} : { layer }),
    ...(name === undefined ? {} : { name }),
    declares: declaredIn(tokens, layer, name),
    error,
    tokens,
  };
}

/** The names `tokens` may declare, a type's tags and any name before the sign of a value included. */
function declaredIn(
  tokens: readonly Token[],
  layer: string | undefined,
  name: string | undefined,
): string[] {
  const own = name === undefined ? [] : [name];
  if (layer === "type") return [...own, ...tokens.flatMap((_, i) => tagAt(tokens, i) ?? [])];
  if (layer !== undefined) return own;
  const end = tokens.findIndex((t) => isOp(t, "=", ":", ":=", "(", "{"));
  return tokens.slice(0, end === -1 ? undefined : end).flatMap((t) => wordOf(t) ?? []);
}

/**
 * The word at `at` of a type that does not parse, where it may be a tag. The name of a built-in
 * type is one only beside a `|`.
 */
function tagAt(tokens: readonly Token[], at: number): string | undefined {
  const word = wordOf(tokens[at]);
  if (word === undefined || !/^[A-Z]/.test(word)) return undefined;
  const beside = isOp(tokens[at - 1], "|") || isOp(tokens[at + 1], "|");
  return beside || !isReservedTypeName(word) ? word : undefined;
}

const isOp = (t: Token | undefined, ...values: string[]): boolean =>
  t?.kind === "op" && values.includes(t.value);
