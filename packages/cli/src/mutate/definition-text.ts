import {
  buildDefIndex,
  type Def,
  LexError,
  lex,
  type Pos,
  parseSource,
  placeOf,
  type Reference,
  readsBuiltin,
  referencesIn,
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
  loadSource,
  type NamedUnread,
  posInText,
  qnameOf,
  referenceSites,
  rewriteHome,
  type Store,
  spliceLines,
} from "../store.ts";
import { escapeRegExp } from "../text.ts";
import { syntaxErrorsOf } from "./write-errors.ts";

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

const HEADER_START: ReadonlyMap<string, RegExp> = new Map([
  ["tile", /^\s*(?:=|[A-Za-z_][A-Za-z0-9_-]*\s*=)/],
  ["type", /^\s*(?:[(=]|tag\s*=)/],
]);

function statesHeader(layer: string, body: string): boolean {
  return HEADER_START.get(layer)?.test(body) ?? false;
}

export function withHeader(layer: string, body: string, header: () => string): string {
  return !HEADER_START.has(layer) || statesHeader(layer, body) ? body : `${header()}${body}`;
}

function headerSpan(
  store: Store,
  entry: DefEntry,
  verb: string,
): { text: string; from: number; to: number } {
  const qname = `${entry.layer}.${entry.name}`;
  const text = definitionText(store, entry);
  const rhs = rightHandSide(entry.def);
  const lines = text.split("\n");
  // Positions relative to the definition's text: its first line is line 1.
  const offset = (line: number, col: number): number =>
    lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + col - 1;
  const { tokens } = parseSource(text);
  const [keyword, name, first] = tokens;
  const inText = rhs === undefined ? undefined : posInText(entry, rhs);
  const at = tokens.findIndex((t) => t.pos.line === inText?.line && t.pos.col === inText.col);
  const eq = tokens[at - 1];
  if (
    inText === undefined ||
    keyword?.kind !== "kw" ||
    keyword.value !== entry.layer ||
    name?.kind !== "ident" ||
    name.value !== entry.name ||
    first === undefined ||
    at < 3 ||
    eq?.kind !== "op" ||
    eq.value !== "="
  ) {
    throw new Error(`${verb} rejected: cannot locate the header of ${qname}`);
  }
  return {
    text,
    from: offset(first.pos.line, first.pos.col),
    to: offset(inText.line, inText.col),
  };
}

/** Where the parser put the right-hand side of a definition that has a header. */
function rightHandSide(def: Def): Pos | undefined {
  switch (def.kind) {
    case "TileDef":
    case "TypeDef":
      return def.body.pos;
    default:
      return undefined;
  }
}

/** A tile's or a type's header and the `=` after it: `error-boundary=Oops = `, `(T) = `, `= `. */
export function headerOf(store: Store, entry: DefEntry | NamedUnread, verb: string): string {
  if (entry.def === undefined) return emptyHeader(entry, verb);
  const { text, from, to } = headerSpan(store, entry, verb);
  return text.slice(from, to);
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

/** `store.source` with `text` in place of the definition's, from its first token to its last. */
export function withText(store: Store, entry: Entry, text: string): string {
  const { start, end } = entry.range;
  return rewriteHome(
    store,
    entry,
    ({ text: file, charsBefore }) =>
      file.slice(0, start - charsBefore) + joinLines(file, [text]) + file.slice(end - charsBefore),
  );
}

/** The definition that ends on `entry`'s first line, or starts on its last, if any. */
function lineMate({ entries }: Store, entry: Entry): "before" | "after" | undefined {
  const at = entries.indexOf(entry);
  if (entries[at - 1]?.range.endLine === entry.range.startLine) return "before";
  if (entries[at + 1]?.range.startLine === entry.range.endLine) return "after";
  return undefined;
}

/** A definition `withoutDefinitions` cut, as `store` held it, and the text the cut took. */
export type Cut = { entry: DefEntry | NamedUnread; text: string };

/**
 * `store.source` without the definitions `qnames` name, each cut where it stands once those
 * before it are, and each cut in the order of `qnames`.
 */
export function withoutDefinitions(
  store: Store,
  qnames: readonly string[],
): { source: string; cuts: Cut[] } {
  let next = store.source;
  const cuts: Cut[] = [];
  for (const q of qnames) {
    const entry = findEntry(store, q);
    const now = loadSource(next);
    const here = findEntry(now, q);
    if (entry === undefined || here === undefined) throw new Error(`Definition "${q}" not found`);
    const cut = withoutDefinition(now, here);
    next = cut.source;
    cuts.push({ entry, text: cut.text });
  }
  return { source: next, cuts };
}

/**
 * `store.source` without the definition, and what it took: the lines it stands on, comments on
 * them included, when no other definition shares them; else its text, and with it the spaces
 * between it and the definition it shares a line with, the one before it when both sides do.
 */
function withoutDefinition(store: Store, entry: Entry): { source: string; text: string } {
  const { source, entries } = store;
  const at = entries.indexOf(entry);
  const { start, end, startLine, endLine } = entry.range;
  const text = definitionText(store, entry);
  switch (lineMate(store, entry)) {
    case "before":
      return { source: source.slice(0, entries[at - 1]!.range.end) + source.slice(end), text };
    case "after":
      return { source: source.slice(0, start) + source.slice(entries[at + 1]!.range.start), text };
    default:
      return {
        source: rewriteHome(store, entry, ({ text: file, linesBefore }) =>
          spliceLines(file, startLine - linesBefore, endLine - linesBefore, []),
        ),
        text: store.lines.slice(startLine - 1, endLine).join("\n"),
      };
  }
}

/** Where a `remove` records a definition stood, so that its revert can put it back there. */
export function removedPlace(
  store: Store,
  entry: Entry,
): { file?: string; after?: string; gap: number; last?: true } {
  const { file } = entry.pos;
  const { text, linesBefore } = homeFile(store, entry);
  const prior = store.entries.slice(0, store.entries.indexOf(entry)).filter(isNamed).at(-1);
  const before = prior?.pos.file?.path === file?.path ? prior : undefined;
  const { startLine, endLine } = entry.range;
  return {
    ...(file === undefined ? {} : { file: file.path }),
    ...(before === undefined ? {} : { after: qnameOf(before) }),
    // None when it starts on the line the one before it ends on: it goes back on the next line.
    gap: Math.max(0, startLine - (before?.range.endLine ?? linesBefore) - 1),
    // A file that ends in a line break splits into one more line, an empty one.
    ...(endLine - linesBefore === text.split("\n").length ? { last: true } : {}),
  };
}

export function bodyOf(store: Store, entry: DefEntry | NamedUnread, verb: string): string {
  if (entry.def === undefined) return unreadBody(store, entry);
  if (HEADER_START.has(entry.layer)) {
    const { text, from } = headerSpan(store, entry, verb);
    return text.slice(from).trimEnd();
  }
  return extractBody(entry.layer, entry.name, definitionText(store, entry));
}

/** What follows the name of one that does not parse. */
function unreadBody(store: Store, entry: NamedUnread): string {
  const text = definitionText(store, entry);
  const first = entry.tokens[2];
  if (first === undefined) return "";
  const { line, col } = posInText(entry, first.pos);
  const lines = text.split("\n").slice(line - 1);
  return [lines[0]!.slice(col - 1), ...lines.slice(1)].join("\n");
}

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

function extractBody(layer: string, name: string, text: string): string {
  const n = escapeRegExp(name);
  switch (layer) {
    case "theme":
    case "motion":
    case "test":
      return text.replace(new RegExp(`^\\s*${layer}\\s+${n}\\s*=\\s*`), "").trimEnd();
    case "slot":
      return text.replace(new RegExp(`^\\s*slot\\s+${n}\\s*:\\s*`), "").trimEnd();
    case "effect":
    case "reducer":
      return text.replace(new RegExp(`^\\s*${layer}\\s+${n}\\s+`), "").trimEnd();
    case "fn":
      return text.replace(new RegExp(`^\\s*fn\\s+${n}\\s*`), "").trimEnd();
    case "app":
      return text.replace(new RegExp(`^\\s*app\\s+${n}\\n?`), "").trimEnd();
    default:
      return text;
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

/** What follows the name: nothing before `(` (`fn f(x: Int)`, `type Box(T)`), a space otherwise. */
const afterName = (rest: string): string => `${rest.startsWith("(") ? "" : " "}${rest}`;

/** `text`, a file's, with `defs` after what it holds, a blank line between the two. */
export function appended(text: string, defs: string): string {
  if (text === "") return `${defs}\n`;
  return text + joinLines(text, [text.endsWith("\n") ? `\n${defs}\n` : `\n\n${defs}\n`]);
}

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
