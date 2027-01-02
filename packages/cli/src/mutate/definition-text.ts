import {
  buildDefIndex,
  type Def,
  joinFiles,
  LexError,
  lex,
  type Pos,
  placeOf,
  type Reference,
  readsBuiltin,
  referencesIn,
  splitFiles,
  type Token,
} from "@kumikijs/compiler";
import {
  type DefEntry,
  definitionText,
  type Entry,
  findEntry,
  homeFile,
  isNamed,
  joinLines,
  lineBreakOf,
  loadSource,
  type NamedUnread,
  offsetsIn,
  posInText,
  qnameOf,
  referenceSites,
  rewriteHome,
  type Store,
  spliceLines,
} from "../store.ts";
import type { Beside } from "./op-log.ts";
import { syntaxErrorsOf } from "./write-errors.ts";
import {
  bodyIn,
  endsLine,
  partsOf,
  rightHandSide,
  type Span,
  standing,
  tokensIn,
} from "./written-text.ts";

export function isDefinitionName(name: string): boolean {
  let tokens: Token[];
  try {
    tokens = lex(name);
  } catch (e) {
    if (e instanceof LexError) return false;
    throw e;
  }
  const [only, end] = tokens;
  return only?.kind === "ident" && only.value === name && end?.kind === "eof";
}

/** A tile's or a type's header and the `=` after it: `error-boundary=Oops = `, `(T) = `, `= `. */
export function headerOf(store: Store, entry: DefEntry | NamedUnread, verb: string): string {
  if (entry.def === undefined) return emptyHeader(entry, verb);
  const text = definitionText(store, entry);
  const rhs = rightHandSide(entry.def);
  const body = rhs && offsetsIn(text)(posInText(entry, rhs));
  const tokens = tokensIn(text);
  const at = tokens.findIndex(({ start }) => start === body);
  const eq = tokens[at - 1]?.token;
  const [, , first] = tokens;
  if (first === undefined || at < 3 || eq?.kind !== "op" || eq.value !== "=") {
    throw new Error(`${verb} rejected: cannot locate the header of ${qnameOf(entry)}`);
  }
  return text.slice(first.start, body);
}

/** The header of one that does not parse, which can be told only where there is nothing in it. */
function emptyHeader(entry: NamedUnread, verb: string): string {
  const after = entry.tokens[2];
  if (after?.kind === "op" && after.value === "=") return "= ";
  const held = entry.layer === "tile" ? "clauses" : "parameters";
  throw new Error(
    `${verb} rejected: ${qnameOf(entry)} does not parse, so its ${held} cannot be kept; start the body with them and their "=", or with "=" for none`,
  );
}

export { definitionText };

/** `store.source` with `text` in place of `span` of the definition's file, and what was there. */
export function writeOver(
  store: Store,
  entry: Entry,
  { start, end }: Span,
  text: string,
): { next: string; prev: string } {
  const lines = homeFile(store, entry).text.slice(start, end).split(/\r?\n/);
  const next = rewriteHome(
    store,
    entry,
    ({ text: file }) => file.slice(0, start) + joinLines(file, [text]) + file.slice(end),
  );
  return { next, prev: lines.join("\n") };
}

/** The definition that ends on `entry`'s first line, or starts on its last, if any. */
function lineMate({ entries }: Store, entry: Entry): "before" | "after" | undefined {
  const at = entries.indexOf(entry);
  if (entries[at - 1]?.range.endLine === entry.range.startLine) return "before";
  if (entries[at + 1]?.range.startLine === entry.range.endLine) return "after";
  return undefined;
}

/** What a write put in a file for a definition: its text, and the line breaks before and after it. */
export type Written = {
  text: string;
  breaks: readonly [before: number, after: number];
  /** Whether the program had no such file before. */
  created: boolean | undefined;
};

/**
 * A definition `withoutDefinitions` cut, as `store` held it, and the text the cut took, which has
 * `above` lines before the definition and `below` after it.
 */
export type Cut = {
  entry: DefEntry | NamedUnread;
  text: string;
  above: number;
  below: number;
  beside?: Beside;
};

/**
 * `store.source` without the definitions `qnames` name, and each cut in the order of `qnames`. The
 * last in the program is cut first, so that each is beside the one it followed on its line. One that
 * still is as an add put it there, as `written` says, is cut with all that the add wrote.
 */
export function withoutDefinitions(
  store: Store,
  qnames: readonly string[],
  written: ReadonlyMap<string, Written> = new Map(),
): { source: string; cuts: Cut[] } {
  let next = store.source;
  const cuts = new Map<string, Cut>();
  const entries = new Map(qnames.map((q) => [q, findEntry(store, q)]));
  const at = (q: string): number => entries.get(q)?.range.start ?? 0;
  for (const q of [...qnames].sort((a, b) => at(b) - at(a))) {
    const entry = entries.get(q);
    const now = loadSource(next);
    const here = findEntry(now, q);
    if (entry === undefined || here === undefined) throw new Error(`Definition "${q}" not found`);
    const added = written.get(q);
    const { source, ...cut } =
      (added && withoutWritten(now, here, added)) ?? withoutDefinition(now, here);
    next = source;
    cuts.set(q, { entry, ...cut });
  }
  return { source: next, cuts: qnames.map((q) => cuts.get(q)!) };
}

type CutText = { source: string } & Omit<Cut, "entry">;

/**
 * `store.source` without what an add wrote for the definition, when it is there still. The line
 * break that ended the line before it stays where more lines follow.
 */
function withoutWritten(
  store: Store,
  entry: Entry,
  { text, breaks: [before, after], created }: Written,
): CutText | undefined {
  const span = standing(store, entry, text);
  const { text: file } = homeFile(store, entry);
  if (span === undefined || !endsLine(file, span.end)) return undefined;
  if (span.start > 0 && file[span.start - 1] !== "\n") return undefined;
  const br = lineBreakOf(file);
  const end = after > 0 && file.startsWith(br, span.end) ? span.end + br.length : span.end;
  let start = span.start;
  for (let n = 0; n < before && file.endsWith(br, start); n++) {
    const more = start - br.length;
    if (end < file.length && more > 0 && !file.endsWith(br, more)) break;
    start = more;
  }
  const kept = file.slice(0, start);
  const gone = file.slice(start, span.start).split(br).length - 1;
  const blank = gone - (kept !== "" && !kept.endsWith(br) ? 1 : 0);
  const { lead, tail } = partsOf(text);
  const linesOf = (s: string): number => s.split("\n").length - 1;
  const left = kept + file.slice(end);
  const path = entry.pos.file?.path;
  const files = splitFiles(store.source);
  return {
    source:
      created && left === "" && files !== undefined
        ? joinFiles(files.filter((f) => f.path !== path))
        : rewriteHome(store, entry, () => left),
    text: "\n".repeat(blank) + text,
    above: blank + linesOf(lead),
    below: linesOf(tail),
  };
}

/**
 * `store.source` without the definition, and what it took: the lines it stands on, comments on
 * them included, when no other definition shares them; else its text, and with it the spaces
 * between it and the definition it shares a line with, the one before it when both sides do.
 */
function withoutDefinition(store: Store, entry: Entry): CutText {
  const { source, entries } = store;
  const at = entries.indexOf(entry);
  const { start, end, startLine, endLine } = entry.range;
  const own = { text: definitionText(store, entry), above: 0, below: 0 };
  switch (lineMate(store, entry)) {
    case "before": {
      const between = source.slice(entries[at - 1]!.range.end, start);
      const comment = between.trimEnd();
      const space = between.slice(comment.length);
      return {
        source: source.slice(0, start - space.length) + source.slice(end),
        ...own,
        beside: { side: "before", space, ...(comment && { comment }) },
      };
    }
    case "after": {
      const between = source.slice(end, entries[at + 1]!.range.start);
      const comment = between.trimStart();
      const space = between.slice(0, between.length - comment.length);
      return {
        source: source.slice(0, start) + source.slice(end + space.length),
        ...own,
        beside: { side: "after", space, ...(comment && { comment }) },
      };
    }
    default:
      return {
        source: rewriteHome(store, entry, ({ text: file, linesBefore }) =>
          spliceLines(file, startLine - linesBefore, endLine - linesBefore, []),
        ),
        ...own,
        text: store.lines.slice(startLine - 1, endLine).join("\n"),
      };
  }
}

/** Where a `remove` records the text it cut stood, so that its revert can put it back there. */
export function removedPlace(
  store: Store,
  { entry, above, below, beside }: Cut,
): { file?: string; after?: string; gap: number; last?: true; beside?: Beside } {
  const { file } = entry.pos;
  const { text, linesBefore } = homeFile(store, entry);
  const prior = store.entries.slice(0, store.entries.indexOf(entry)).filter(isNamed).at(-1);
  const before = prior?.pos.file?.path === file?.path ? prior : undefined;
  const { startLine, endLine } = entry.range;
  return {
    ...(file === undefined ? {} : { file: file.path }),
    ...(before === undefined ? {} : { after: qnameOf(before) }),
    // None when it starts on the line the one before it ends on: it goes back on the next line.
    gap: Math.max(0, startLine - above - (before?.range.endLine ?? linesBefore) - 1),
    // A file that ends in a line break splits into one more line, an empty one.
    ...(endLine + below - linesBefore === text.split("\n").length ? { last: true } : {}),
    ...(beside === undefined ? {} : { beside }),
  };
}

/** What follows the name of the definition, which may not parse. */
export const bodyOf = (store: Store, entry: DefEntry | NamedUnread): string =>
  bodyIn(entry.layer, definitionText(store, entry));

export function headerItems(def: Def | undefined): string[] {
  switch (def?.kind) {
    case "TileDef":
      return [
        ...(def.in !== undefined ? ["in"] : []),
        ...(def.errorBoundary !== undefined ? ["error-boundary"] : []),
        ...(def.scrollRestoration === false ? ["scroll-restoration"] : []),
        ...(def.subRoutes !== undefined ? ["sub-routes"] : []),
      ];
    case "TypeDef":
      return [
        ...def.params.map((p) => `parameter ${p}`),
        ...(def.tag !== undefined ? ["tag"] : []),
      ];
    default:
      return [];
  }
}

/** Every place `entry`'s name is spelled: the token after its keyword, and each reference. */
export function nameSites(
  store: Store,
  entry: DefEntry,
): { own: Pos | undefined; refs: Pos[]; unpositioned: string[] } {
  const refs: Pos[] = [];
  const unpositioned: string[] = [];
  for (const e of store.defs) {
    const from = `${e.layer}.${e.name}`;
    let reachable = true;
    for (const r of referenceSites(store, from)) {
      if (r.layer !== entry.layer || r.name !== entry.name) continue;
      if (r.pos) refs.push(r.pos);
      else reachable = false;
    }
    if (!reachable) unpositioned.push(from);
  }
  return { own: entry.namePos, refs, unpositioned };
}

const at = (p: Pos): string => `${p.line}:${p.col}`;

type Read = { pos: Pos; from: string; reads: string; ref: Reference };

const FROM_BUILTIN: Partial<Record<Reference["layer"], string>> = {
  fn: "the builtin",
  type: "the standard type",
};

/** Each positioned one of `refs`, which `from` makes, by where it is, and what it reads. */
function readsIn(from: string, refs: readonly Reference[]): Map<string, Read> {
  const out = new Map<string, Read>();
  for (const ref of refs) {
    if (!ref.pos) continue;
    // The build renders the builtin there, so a rename that lands on it renders something else.
    const reads = ref.builtin ? `the builtin ${ref.name}` : `${ref.layer}.${ref.name}`;
    out.set(at(ref.pos), { pos: ref.pos, from, reads, ref });
  }
  return out;
}

function readsAt(store: Store): Map<string, Read> {
  const names = store.defs.map((e) => `${e.layer}.${e.name}`);
  return new Map(names.flatMap((from) => [...readsIn(from, referenceSites(store, from))]));
}

/** What the name `ref` spells reads where no definition takes it. */
function undefinedRead({ ref: { layer, name } }: Read): string | undefined {
  return readsBuiltin(layer, name) ? `${FROM_BUILTIN[layer]} ${name}` : undefined;
}

/** Why a write that captures the name is refused. */
export const captureProblem = ({
  definition,
  name,
  pos,
  was,
  would,
}: Omit<Capture, "was"> & { was: string | undefined }): string =>
  `${definition} names ${name} at ${placeOf(pos)}, where it reads ${was ?? "no definition"} and would read ${would} instead`;

/** A name that reads something else once a write is done, in a definition whose text it leaves. */
export type Capture = {
  /** The definition the name is in. */
  definition: string;
  name: string;
  pos: Pos;
  was: string;
  would: string;
};

/** Every name going from `before` to `after` captures; none for one that reads nothing on one side. */
export function capturesOf(before: Store, after: Store): Capture[] {
  const captures: Capture[] = [];
  const had = buildDefIndex(before.program);
  const has = buildDefIndex(after.program);
  for (const old of before.defs) {
    const name = `${old.layer}.${old.name}`;
    const now = after.byQName.get(name);
    if (!now || definitionText(before, old) !== definitionText(after, now)) continue;
    // One tree under both indexes, so a name is at the same position on both sides.
    const was = readsIn(name, referencesIn(old.def, had));
    const would = readsIn(name, referencesIn(old.def, has));
    for (const [pos, read] of new Map([...was, ...would])) {
      const from = was.get(pos)?.reads ?? undefinedRead(read);
      const to = would.get(pos)?.reads ?? undefinedRead(read);
      if (from === undefined || to === undefined || from === to) continue;
      captures.push({
        definition: name,
        name: read.ref.name,
        pos: read.pos,
        was: from,
        would: to,
      });
    }
  }
  return captures;
}

/**
 * Why renaming `entry` to `to` would change what a name reads, given `next`, the source with its
 * name respelled at `sites` (its own name and `refs`): a read it rewrote that no longer reads it,
 * or a name already spelled `to` that would come to read it. Positions are the ones in the text
 * before the rename, which the refusal leaves as it is. `undefined` when every read stays put.
 */
export function renameCapture(
  store: Store,
  entry: DefEntry,
  refs: readonly Pos[],
  sites: readonly Pos[],
  next: string,
  to: string,
): string | undefined {
  const after = loadSource(next);
  // The commit refuses a name that leaves something unparsed.
  if (syntaxErrorsOf(after).length > syntaxErrorsOf(store).length) return undefined;
  const delta = to.length - entry.name.length;
  const earlier = (p: Pos, col: (s: Pos) => number): number =>
    sites.filter((s) => s.line === p.line && col(s) < p.col).length;
  const shifted = (p: Pos): Pos => ({
    ...p,
    col: p.col + delta * earlier(p, (s) => s.col),
  });
  const unshifted = (p: Pos): Pos => ({
    ...p,
    col: p.col - delta * earlier(p, (s) => shifted(s).col),
  });
  const renamed = `${entry.layer}.${to}`;
  const before = readsAt(store);
  const now = readsAt(after);
  for (const p of refs) {
    const read = now.get(at(shifted(p)));
    if (read?.reads === renamed) continue;
    const where = `${before.get(at(p))?.from} reads it at ${placeOf(p)}, where ${to} would`;
    return read ? `${where} read ${read.reads} instead` : `${where} not read it`;
  }
  const rewritten = new Set(refs.map((p) => at(shifted(p))));
  for (const [key, read] of now) {
    if (read.reads !== renamed || rewritten.has(key)) continue;
    const pos = unshifted(read.pos);
    const was = before.get(at(pos))?.reads ?? undefinedRead(read);
    return captureProblem({
      definition: read.from,
      name: read.ref.name,
      pos,
      was,
      would: renamed,
    });
  }
  return undefined;
}

export function respell(
  lines: readonly string[],
  sites: readonly Pos[],
  from: string,
  to: string,
  verb: string,
): string[] {
  const out = lines.slice();
  // Last first, so a respelling moves no site still to come.
  const places = new Map(sites.map((p) => [at(p), p]));
  for (const p of [...places.values()].sort((a, b) => b.line - a.line || b.col - a.col)) {
    const text = out[p.line - 1];
    if (text === undefined) {
      throw new Error(`${verb} aborted: reference at ${placeOf(p)} is past the end of the file`);
    }
    const start = p.col - 1;
    const end = start + from.length;
    if (text.slice(start, end) !== from) {
      throw new Error(
        `${verb} aborted: expected "${from}" at ${placeOf(p)} but found "${text.slice(start, end)}"`,
      );
    }
    out[p.line - 1] = text.slice(0, start) + to + text.slice(end);
  }
  return out;
}

export function splitQname(qname: string): [string, string] {
  const dot = qname.indexOf(".");
  if (dot < 0) throw new Error(`qname must be "<layer>.<name>": ${qname}`);
  return [qname.slice(0, dot), qname.slice(dot + 1)];
}

/**
 * `text`, a file's, with the definitions `defs` after what it holds, an empty line between each two,
 * and the line breaks that were written around each of them.
 */
export function appended(
  text: string,
  defs: readonly string[],
): { text: string; breaks: [before: number, after: number][] } {
  const before = text === "" ? 0 : text.endsWith("\n") ? 1 : 2;
  const breaks = defs.map((_, i): [number, number] => [i === 0 ? before : 1, 1]);
  const written = defs.map((def, i) => `${"\n".repeat(breaks[i]![0])}${def}\n`).join("");
  return { text: text + joinLines(text, [written]), breaks };
}
