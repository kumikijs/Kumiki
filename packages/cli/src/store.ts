import { statSync } from "node:fs";
import { resolve } from "node:path";
import type { Def, Program, Token } from "@kumikijs/compiler";
import {
  buildDefIndex,
  lex,
  type Pos,
  parse,
  type Reference,
  referencesIn,
  rewriteFile,
  splitFiles,
} from "@kumikijs/compiler";
import { isProgramDirectory, readProgram } from "@kumikijs/compiler/node";

/** Where a definition's text is: from its first token to its last, whatever the line layout. */
export type DefRange = {
  /** 1-based line of its first token. */
  startLine: number;
  /** 1-based line its last token ends on. */
  endLine: number;
  /** Offset in the source of its first token. */
  start: number;
  /** Offset in the source just past its last token. */
  end: number;
};

export type DefEntry = {
  layer: string;
  name: string;
  def: Def;
  range: DefRange;
  /** Where its own name is spelled: the token after its keyword. */
  namePos: Pos | undefined;
};

export type Store = {
  source: string;
  lines: string[];
  program: Program;
  defs: DefEntry[];
  byQName: Map<string, DefEntry>;
  /** Lazily built by `refTable`; qname -> the references that definition makes. */
  refs?: Map<string, Reference[]>;
};

const LAYER_OF = {
  TypeDef: "type",
  SlotDef: "slot",
  EffectDef: "effect",
  ReducerDef: "reducer",
  TileDef: "tile",
  FnDef: "fn",
  AppDef: "app",
  ThemeDef: "theme",
  MotionDef: "motion",
  TestDef: "test",
} as const;
// Exactly one row for each definition kind: a kind without one, or a row for no kind, is an error.
LAYER_OF satisfies Record<Def["kind"], string> &
  Record<Exclude<keyof typeof LAYER_OF, Def["kind"]>, never>;

export const LAYERS: (typeof LAYER_OF)[Def["kind"]][] = Object.values(LAYER_OF);

// Asks only whether there is a program at the path, not whether it parses: `check` and `fix` exist
// to diagnose and repair one that does not parse. Among what is there, only a directory that is no
// program is refused, so a FIFO or a character device such as `/dev/stdin` is still read as a file.
export function requireSourceFile(path: string): string {
  const abs = resolve(process.cwd(), path);
  // `undefined` is a path with no entry (ENOENT, ENOTDIR). Any other failure
  // to look, such as a directory that may not be searched, throws as it is.
  const entry = statSync(abs, { throwIfNoEntry: false });
  if (entry === undefined) throw new Error(`File "${abs}" not found`);
  if (entry.isDirectory() && !isProgramDirectory(abs)) {
    throw new Error(
      `"${abs}" is a directory, and only one whose name ends in ".kumiki" is a program`,
    );
  }
  return abs;
}

export function load(path: string): Store {
  return loadSource(readProgram(path));
}

// A lone `\r` is whitespace inside a line, not a line break.
const LINE_BREAK = /\r?\n/;

/** `load` for source text that is not (or not yet) on disk. */
export function loadSource(source: string): Store {
  const lines = source.split(LINE_BREAK);
  const tokens = lex(source);
  const program = parse(tokens);
  const defs = buildEntries(program, source, tokens);
  const byQName = new Map<string, DefEntry>();
  for (const e of defs) byQName.set(`${e.layer}.${e.name}`, e);
  return { source, lines, program, defs, byQName };
}

/**
 * Edits go through these offsets rather than a split and a `\n` join, which
 * would rewrite every CRLF in the file to LF.
 */
export function lineSpan(text: string, line: number): { start: number; end: number } | null {
  if (line < 1) return null;
  let start = 0;
  for (let n = 1; n < line; n++) {
    const nl = text.indexOf("\n", start);
    if (nl === -1) return null;
    start = nl + 1;
  }
  const nl = text.indexOf("\n", start);
  if (nl === -1) return { start, end: text.length };
  return { start, end: text[nl - 1] === "\r" ? nl - 1 : nl };
}

export function lineBreakOf(text: string): string {
  return LINE_BREAK.exec(text)?.[0] ?? "\n";
}

/** The definition `pos` is in; none for a place outside them, as a program without an `app` has. */
export function definitionAt(store: Store, pos: Pos): DefEntry | undefined {
  const line = lineSpan(store.source, pos.line);
  if (line === null) return undefined;
  const at = line.start + pos.col - 1;
  return store.defs.find(({ range }) => range.start <= at && at < range.end);
}

/** A body or a patch carries whichever line break it was written with; the file keeps one. */
export function joinLines(source: string, lines: readonly string[]): string {
  return lines.join("\n").split(LINE_BREAK).join(lineBreakOf(source));
}

/** The empty range `to === from - 1` inserts before line `from`. */
export function spliceLines(
  text: string,
  from: number,
  to: number,
  lines: readonly string[],
): string {
  const first = lineSpan(text, from);
  const last = lineSpan(text, to);
  if (first === null || to < from - 1 || (to > 0 && last === null)) {
    throw new Error(`lines ${from} to ${to} are not lines of the text`);
  }
  if (lines.length > 0) {
    // With `to` 0 they go before line 1, where no line's break follows them,
    // so the file's does.
    const rest = last === null ? lineBreakOf(text) + text : text.slice(last.end);
    return text.slice(0, first.start) + joinLines(text, lines) + rest;
  }
  const next = lineSpan(text, to + 1);
  if (next !== null) return text.slice(0, first.start) + text.slice(next.start);
  const prev = lineSpan(text, from - 1);
  return prev === null ? "" : text.slice(0, prev.end);
}

function buildEntries(program: Program, source: string, tokens: Token[]): DefEntry[] {
  const lineStarts = [0];
  for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1)) {
    lineStarts.push(i + 1);
  }
  const offsetOf = (p: Pos): number => lineStarts[p.line - 1]! + p.col - 1;
  // A definition's first token is the word that opens it, and its tokens run up to the next one's.
  const firsts: number[] = [];
  let at = 0;
  for (const d of program.defs) {
    while (at < tokens.length && !samePos(tokens[at]!.pos, d.pos)) at++;
    firsts.push(at);
  }
  return program.defs.map((d, i) => {
    const first = tokens[firsts[i]!]!;
    // Past the end of its file too, when it is the last one there.
    let end = firsts[i + 1] ?? tokens.length;
    while (tokens[end - 1]!.kind === "eof") end--;
    const last = tokens[end - 1]!;
    const lastAt = offsetOf(last.pos);
    const stop = lastAt + tokenLength(source, lastAt, last);
    const own = "name" in d ? d.name : "_";
    const name = tokens[firsts[i]! + 1];
    return {
      layer: LAYER_OF[d.kind],
      name: own,
      def: d,
      range: {
        startLine: first.pos.line,
        endLine: last.pos.line + (source.slice(lastAt, stop).match(/\n/g)?.length ?? 0),
        start: offsetOf(first.pos),
        end: stop,
      },
      namePos: name?.kind === "ident" && name.value === own ? name.pos : undefined,
    };
  });
}

function samePos(a: Pos, b: Pos): boolean {
  return a.line === b.line && a.col === b.col;
}

/** How many characters of `source`, from `at`, the token `t` there takes. */
export function tokenLength(source: string, at: number, t: Token): number {
  switch (t.kind) {
    case "num":
      return t.raw.length;
    case "str": {
      // A string's value has its escapes decoded, so its length is read off the source.
      let i = at + 1;
      while (i < source.length && source[i] !== '"') i += source[i] === "\\" ? 2 : 1;
      return i + 1 - at;
    }
    case "eof":
      return 0;
    default:
      return t.value.length;
  }
}

/**
 * Where a report says a definition is: its lines, as its file counts them, and the file when the
 * program has several.
 */
export function linesInFile({ def, range }: DefEntry): {
  file?: string;
  startLine: number;
  endLine: number;
} {
  const { file } = def.pos;
  const { startLine, endLine } = range;
  if (file === undefined) return { startLine, endLine };
  return { file: file.path, startLine: file.line, endLine: file.line + endLine - startLine };
}

/** `1-3`, after the file when the program has several. */
export function describeLines(entry: DefEntry): string {
  const { file, startLine, endLine } = linesInFile(entry);
  return `${file === undefined ? "" : `${file}:`}${startLine}-${endLine}`;
}

/** The file the definition is in: its text, and how much of the program's text is before it. */
export type HomeFile = { text: string; linesBefore: number; charsBefore: number };

export function homeFile(store: Store, { def: { pos } }: DefEntry): HomeFile {
  const { source } = store;
  if (pos.file === undefined) return { text: source, linesBefore: 0, charsBefore: 0 };
  const { path, line } = pos.file;
  const text = splitFiles(source)?.find((f) => f.path === path)?.text ?? "";
  const linesBefore = pos.line - line;
  return { text, linesBefore, charsBefore: lineSpan(source, linesBefore + 1)?.start ?? 0 };
}

/** `store.source` with what `rewrite` makes of the file the definition is in. */
export function rewriteHome(
  store: Store,
  entry: DefEntry,
  rewrite: (home: HomeFile) => string,
): string {
  const home = homeFile(store, entry);
  return rewriteFile(store.source, entry.def.pos.file?.path, () => rewrite(home));
}

/** The definition's text, from its first token to its last, with `\n` line breaks. */
export function definitionText(store: Store, entry: DefEntry): string {
  return store.source.slice(entry.range.start, entry.range.end).split(LINE_BREAK).join("\n");
}

/** Where `pos`, a position in the file, is in the definition's text, which starts at 1:1. */
export function posInText(entry: DefEntry, pos: Pos): Pos {
  const line = pos.line - entry.range.startLine + 1;
  return { line, col: line === 1 ? pos.col - entry.def.pos.col + 1 : pos.col };
}

/** Where `pos`, a position in the definition's text, is in the file. */
export function posInFile(entry: DefEntry, pos: Pos): Pos {
  const line = pos.line + entry.range.startLine - 1;
  return { line, col: pos.line === 1 ? pos.col + entry.def.pos.col - 1 : pos.col };
}

export function viewDef(store: Store, qname: string): string | null {
  const e = store.byQName.get(qname);
  return e ? definitionText(store, e) : null;
}

export function viewWithDeps(store: Store, qname: string): string | null {
  if (!store.byQName.has(qname)) return null;
  const seen = new Set<string>();
  const order: string[] = [];
  const visit = (q: string): void => {
    if (seen.has(q)) return;
    seen.add(q);
    const refs = directDeps(store, q);
    for (const r of refs) visit(r);
    order.push(q);
  };
  visit(qname);
  return order
    .map((q) => viewDef(store, q))
    .filter((s) => s !== null)
    .join("\n\n");
}

function refTable(store: Store): Map<string, Reference[]> {
  if (store.refs) return store.refs;
  const index = buildDefIndex(store.program);
  const table = new Map<string, Reference[]>();
  for (const e of store.defs) table.set(`${e.layer}.${e.name}`, referencesIn(e.def, index));
  store.refs = table;
  return table;
}

export function directDeps(store: Store, qname: string): string[] {
  const refs = refTable(store).get(qname);
  if (!refs) return [];
  const out = new Set<string>();
  for (const r of refs) {
    const q = `${r.layer}.${r.name}`;
    if (q !== qname) out.add(q);
  }
  return Array.from(out).sort();
}

export type RefSite = {
  qname: string;
  layer: string;
  name: string;
  /** The file, when the program has several; `line` is then its line. */
  file?: string;
  line: number;
};

/** Where a report says a reference is: its line, after the file when the program has several. */
export function describeSite({ file, line }: RefSite): string {
  return file === undefined ? `${line}` : `${file}:${line}`;
}

/** Orders references as the program is read: its files by their paths, then the lines of each. */
export function compareSites(a: RefSite, b: RefSite): number {
  const [fileA, fileB] = [a.file ?? "", b.file ?? ""];
  if (fileA !== fileB) return fileA < fileB ? -1 : 1;
  return a.line - b.line;
}

export function findReferences(store: Store, targetQname: string): RefSite[] {
  const target = store.byQName.get(targetQname);
  if (!target) return [];
  const out: RefSite[] = [];
  const seen = new Set<string>();
  for (const e of store.defs) {
    if (e === target) continue;
    const from = `${e.layer}.${e.name}`;
    for (const r of refTable(store).get(from) ?? []) {
      if (`${r.layer}.${r.name}` !== targetQname) continue;
      const key = `${from}:${r.pos?.line ?? 0}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const { line, file } = r.pos ?? e.def.pos;
      out.push({
        qname: from,
        layer: e.layer,
        name: e.name,
        ...(file === undefined ? { line } : { file: file.path, line: file.line }),
      });
    }
  }
  return out.sort(compareSites);
}

/** Every reference site inside `qname`'s own body, for a precise rewrite. */
export function referenceSites(store: Store, qname: string): Reference[] {
  return refTable(store).get(qname) ?? [];
}

export function listDefs(store: Store, layer?: string): DefEntry[] {
  if (layer) return store.defs.filter((e) => e.layer === layer);
  return store.defs;
}
