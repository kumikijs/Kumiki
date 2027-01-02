import { statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  buildDefIndex,
  type Def,
  type KumikiError,
  type ParsedSource,
  type Pos,
  type Program,
  parseFailure,
  parseSource,
  placeOf,
  type Reference,
  referencesIn,
  rewriteFile,
  type SourceError,
  splitFiles,
  type Token,
  type UnreadDef,
} from "@kumikijs/compiler";
import { isProgramDirectory, readProgram } from "@kumikijs/compiler/node";
import { refuseOneFile } from "./enclosing-program.ts";
import { namesIn } from "./text.ts";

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

type Placed = {
  /** Where its first token is. */
  pos: Pos;
  range: DefRange;
  /** Its tokens, from its first to its last. */
  tokens: readonly Token[];
};

export type DefEntry = Placed & {
  layer: string;
  name: string;
  def: Def;
  /** Where its own name is spelled: the token after its keyword. */
  namePos: Pos | undefined;
  /** A syntax error in it that it parses around, such as a comment another language has. */
  error?: SourceError;
};

/** A definition that does not parse, with the layer and the name its first words say, if any. */
export type UnreadEntry = Placed & {
  layer?: string;
  name?: string;
  def?: undefined;
  error: SourceError;
};

/** One whose first words say what it is, so that it can be asked for by its qualified name. */
export type NamedUnread = UnreadEntry & { layer: string; name: string };

export type Entry = DefEntry | UnreadEntry;

export type Store = {
  source: string;
  lines: string[];
  program: Program;
  /** The definitions, those that do not parse among them, in the order of the source. */
  entries: Entry[];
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

// Asks only whether the path names a program, not whether it parses. Among what is there, only
// a directory that is no program is refused, so a FIFO or a character device such as `/dev/stdin` is
// still read as a file.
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
  refuseOneFile(abs);
  return abs;
}

/** `requireSourceFile` for a verb that begins the program where there is none at the path yet. */
export function requireSourceFileOrNew(path: string): string {
  const abs = resolve(process.cwd(), path);
  if (statSync(abs, { throwIfNoEntry: false }) !== undefined) return requireSourceFile(path);
  refuseOneFile(abs);
  const dir = dirname(abs);
  if (statSync(dir, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new Error(`"${abs}" cannot be created: there is no directory "${dir}"`);
  }
  if (!abs.endsWith(".kumiki")) {
    throw new Error(
      `File "${abs}" not found, and only one whose name ends in ".kumiki" is created`,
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
  const parsed = parseSource(source);
  const entries = buildEntries(parsed, source);
  const defs = entries.filter((e) => e.def !== undefined);
  const byQName = new Map(defs.map((e) => [`${e.layer}.${e.name}`, e]));
  return { source, lines, program: parsed.program, entries, defs, byQName };
}

/** `<layer>.<name>`, as far as the definition says them. */
export function qnameOf(entry: DefEntry | NamedUnread): string;
export function qnameOf(entry: Entry): string | undefined;
export function qnameOf({ layer, name }: Entry): string | undefined {
  return layer === undefined || name === undefined ? undefined : `${layer}.${name}`;
}

/** `<layer>.<name>`, with `?` for what the definition does not say. */
export const labelOf = ({ layer = "?", name = "?" }: Entry): string => `${layer}.${name}`;

export const isNamed = (e: Entry): e is DefEntry | NamedUnread => qnameOf(e) !== undefined;

/** The definition `qname` names; one that does not parse only where no other has the name. */
export function findEntry(store: Store, qname: string): DefEntry | NamedUnread | undefined {
  return (
    store.byQName.get(qname) ?? store.entries.filter(isNamed).find((e) => qnameOf(e) === qname)
  );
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
function definitionAt(store: Store, pos: Pos): Entry | undefined {
  const line = lineSpan(store.source, pos.line);
  if (line === null) return undefined;
  const at = line.start + pos.col - 1;
  return store.entries.find(({ range }) => range.start <= at && at < range.end);
}

/** The definition the diagnostic is of, if any. */
export function definitionOf(
  store: Store,
  { code, pos }: Pick<KumikiError, "code" | "pos">,
): Entry | undefined {
  // What a definition misses at its end is reported where the next one starts.
  const ended = code === "E0000" && store.entries.find(({ error }) => error?.pos === pos);
  return ended || definitionAt(store, pos);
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

const isBefore = (a: Pos, b: Pos): boolean =>
  a.line < b.line || (a.line === b.line && a.col < b.col);

/** Tells how many characters of `source` are before a position in it. */
export function offsetsIn(source: string): (p: Pos) => number {
  const lineStarts = [0];
  for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1)) {
    lineStarts.push(i + 1);
  }
  return (p) => lineStarts[p.line - 1]! + p.col - 1;
}

function buildEntries({ program, tokens }: ParsedSource, source: string): Entry[] {
  const offsetOf = offsetsIn(source);
  const placed = (own: readonly Token[]): Placed => {
    const [first, last] = [own[0]!, own.at(-1)!];
    const lastAt = offsetOf(last.pos);
    const end = lastAt + tokenLength(source, lastAt, last);
    const startLine = first.pos.line;
    const endLine = last.pos.line + (source.slice(lastAt, end).match(/\n/g)?.length ?? 0);
    const range = { startLine, endLine, start: offsetOf(first.pos), end };
    return { pos: first.pos, range, tokens: own };
  };
  const unread = program.unread?.defs ?? [];
  // The others are in a definition that parses around them, or in none.
  const elsewhere = (program.unread?.errors ?? []).filter((e) =>
    unread.every((d) => d.error !== e),
  );
  const all = mergedByPlace(program.defs, unread);
  // A definition's first token is the word that opens it, and its tokens run up to the next one's.
  const firsts: number[] = [];
  let at = 0;
  for (const { pos } of all) {
    while (at < tokens.length && !samePos(tokens[at]!.pos, pos)) at++;
    firsts.push(at);
  }
  return all.map(({ def }, i): Entry => {
    if ("tokens" in def) {
      const { layer, name, error } = def;
      return {
        ...(layer === undefined ? {} : { layer }),
        ...(name === undefined ? {} : { name }),
        ...placed(def.tokens),
        error,
      };
    }
    // Past the end of its file too, when it is the last one there.
    let end = firsts[i + 1] ?? tokens.length;
    while (tokens[end - 1]!.kind === "eof") end--;
    const own = tokens.slice(firsts[i], end);
    const name = "name" in def ? def.name : "_";
    const named = own[1];
    const error = elsewhere.find(
      (e) => !isBefore(e.pos, own[0]!.pos) && !isBefore(own.at(-1)!.pos, e.pos),
    );
    return {
      layer: LAYER_OF[def.kind],
      name,
      def,
      ...placed(own),
      namePos: named?.kind === "ident" && named.value === name ? named.pos : undefined,
      ...(error === undefined ? {} : { error }),
    };
  });
}

/** Both in the order of the source, which each is in. */
function mergedByPlace(
  defs: readonly Def[],
  unread: readonly UnreadDef[],
): { pos: Pos; def: Def | UnreadDef }[] {
  const all = [
    ...defs.map((def) => ({ pos: def.pos, def })),
    ...unread.map((def) => ({ pos: def.tokens[0]!.pos, def })),
  ];
  return unread.length === 0 ? all : all.sort((a, b) => (isBefore(a.pos, b.pos) ? -1 : 1));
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
export function linesInFile({ pos: { file }, range }: Entry): {
  file?: string;
  startLine: number;
  endLine: number;
} {
  const { startLine, endLine } = range;
  if (file === undefined) return { startLine, endLine };
  return { file: file.path, startLine: file.line, endLine: file.line + endLine - startLine };
}

/** `1-3`, after the file when the program has several. */
export function describeLines(entry: Entry): string {
  const { file, startLine, endLine } = linesInFile(entry);
  return `${file === undefined ? "" : `${file}:`}${startLine}-${endLine}`;
}

/** What a list says of a definition with a syntax error. */
export const describeFault = ({ pos, reason }: SourceError): string =>
  `does not parse (E0000 at ${placeOf(pos)}): ${reason}`;

/** The file the definition is in: its text, and how much of the program's text is before it. */
export type HomeFile = { text: string; linesBefore: number; charsBefore: number };

export function homeFile(store: Store, { pos }: Entry): HomeFile {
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
  entry: Entry,
  rewrite: (home: HomeFile) => string,
): string {
  const home = homeFile(store, entry);
  return rewriteFile(store.source, entry.pos.file?.path, () => rewrite(home));
}

/** The definition's text, from its first token to its last, with `\n` line breaks. */
export function definitionText(store: Store, entry: Entry): string {
  return store.source.slice(entry.range.start, entry.range.end).split(LINE_BREAK).join("\n");
}

/** Where `pos`, a position in the file, is in the definition's text, which starts at 1:1. */
export function posInText(entry: Entry, pos: Pos): Pos {
  const line = pos.line - entry.range.startLine + 1;
  return { line, col: line === 1 ? pos.col - entry.pos.col + 1 : pos.col };
}

/** Where `pos`, a position in the definition's text, is in the file. */
export function posInFile(entry: Entry, pos: Pos): Pos {
  const line = pos.line + entry.range.startLine - 1;
  return { line, col: pos.line === 1 ? pos.col + entry.pos.col - 1 : pos.col };
}

export function viewDef(store: Store, qname: string): string | null {
  const e = findEntry(store, qname);
  return e ? definitionText(store, e) : null;
}

/** `qname`, with what it refers to, directly or through others, before it. */
function withDeps(store: Store, qname: string): string[] {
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
  return order;
}

export function viewWithDeps(store: Store, qname: string): string | null {
  if (findEntry(store, qname) === undefined) return null;
  return definitionsWithDeps(store, qname)
    .map(({ text }) => text)
    .join("\n\n");
}

/** A definition as `viewWithDeps` shows it, `distance` references from the one that was asked for. */
export type ViewedDefinition = { qname: string; text: string; distance: number };

/** What `viewWithDeps` shows, one by one. */
export function definitionsWithDeps(store: Store, qname: string): ViewedDefinition[] {
  const distances = new Map([[qname, 0]]);
  // A map goes on to what is added to it while it is walked.
  for (const [q, distance] of distances) {
    for (const dep of directDeps(store, q)) {
      if (!distances.has(dep)) distances.set(dep, distance + 1);
    }
  }
  return withDeps(store, qname).flatMap((q) => {
    const text = viewDef(store, q);
    return text === null ? [] : { qname: q, text, distance: distances.get(q) ?? 0 };
  });
}

/** The syntax errors of what `viewDef` shows, or `viewWithDeps` with `deps`. */
export function viewedErrors(store: Store, qname: string, deps: boolean): KumikiError[] {
  return (deps ? withDeps(store, qname) : [qname]).flatMap((q) => {
    const error = findEntry(store, q)?.error;
    return error === undefined ? [] : parseFailure(error);
  });
}

function refTable(store: Store): Map<string, Reference[]> {
  if (store.refs) return store.refs;
  const index = buildDefIndex(store.program);
  const table = new Map<string, Reference[]>();
  for (const e of store.defs) table.set(`${e.layer}.${e.name}`, referencesIn(e.def, index));
  store.refs = table;
  return table;
}

/** The definitions `qname` refers to; for one that does not parse, those it may refer to. */
export function directDeps(store: Store, qname: string): string[] {
  const refs = refTable(store).get(qname);
  if (!refs) {
    const entry = findEntry(store, qname);
    if (entry === undefined) return [];
    const named = store.entries
      .filter(isNamed)
      .filter((e) => e !== entry && entry.tokens.some((t) => mayName(t, e)));
    return [...new Set(named.map((e) => qnameOf(e)))].sort();
  }
  const out = new Set<string>();
  for (const r of refs) {
    const q = `${r.layer}.${r.name}`;
    if (q !== qname) out.add(q);
  }
  return Array.from(out).sort();
}

/** The layers whose definitions a prop may name in quotes. */
const QUOTED_LAYERS: ReadonlySet<string> = new Set(["motion", "reducer"]);

/** Whether `t`, in a definition that does not parse, may name the one of `layer` called `name`. */
function mayName(t: Token, { layer, name }: Pick<RefSite, "layer" | "name">): boolean {
  switch (t.kind) {
    case "ident":
    case "kw":
      return t.value === name;
    case "str":
      return t.value === name && QUOTED_LAYERS.has(layer);
    case "bad":
      return namesIn(t.value).includes(name);
    default:
      return false;
  }
}

const lineInFile = ({ line, file }: Pos): Pick<RefSite, "file" | "line"> =>
  file === undefined ? { line } : { file: file.path, line: file.line };

export type RefSite = {
  qname: string;
  layer: string;
  name: string;
  /** The file, when the program has several; `line` is then its line. */
  file?: string;
  line: number;
};

/** A definition that does not parse and has a name among its words, so that it may refer to it. */
export type Mention = Pick<RefSite, "file" | "line"> & {
  /** The definition, with `?` for its layer or its name where it does not say that. */
  label: string;
  qname: string | undefined;
};

/** What a report says after a mention, which a reference has nothing after. */
export const MAY_REFER = "has the name, and does not parse";

/** Each definition that does not parse and may refer to `qname`, at the first word that may. */
export function mentionsOf(store: Store, qname: string): Mention[] {
  const dot = qname.indexOf(".");
  const named = { layer: qname.slice(0, dot), name: qname.slice(dot + 1) };
  return store.entries.flatMap((e) => {
    if (e.def !== undefined || qnameOf(e) === qname) return [];
    const word = e.tokens.find((t) => mayName(t, named));
    return word === undefined
      ? []
      : { label: labelOf(e), qname: qnameOf(e), ...lineInFile(word.pos) };
  });
}

/** Where a report says a reference is: its line, after the file when the program has several. */
export function describeSite({ file, line }: Pick<RefSite, "file" | "line">): string {
  return file === undefined ? `${line}` : `${file}:${line}`;
}

/** Orders references as the program is read: its files by their paths, then the lines of each. */
export function compareSites(a: RefSite, b: RefSite): number {
  const [fileA, fileB] = [a.file ?? "", b.file ?? ""];
  if (fileA !== fileB) return fileA < fileB ? -1 : 1;
  return a.line - b.line;
}

export function findReferences(store: Store, targetQname: string): RefSite[] {
  const target = findEntry(store, targetQname);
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
      out.push({ qname: from, layer: e.layer, name: e.name, ...lineInFile(r.pos ?? e.pos) });
    }
  }
  return out.sort(compareSites);
}

/** Every reference site inside `qname`'s own body, for a precise rewrite. */
export function referenceSites(store: Store, qname: string): Reference[] {
  return refTable(store).get(qname) ?? [];
}

/** The definitions of `layer`, or all: also the ones that do not say theirs, which may be any. */
export function listDefs(store: Store, layer?: string): Entry[] {
  if (!layer) return store.entries;
  return store.entries.filter((e) => e.layer === undefined || e.layer === layer);
}
