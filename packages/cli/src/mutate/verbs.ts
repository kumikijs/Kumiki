import { existsSync } from "node:fs";
import { BUILTIN_EFFECTS, rewriteFile, splitFiles } from "@kumikijs/compiler";
import { isProgramDirectory } from "@kumikijs/compiler/node";
import {
  compareSites,
  type DefEntry,
  describeFault,
  describeSite,
  findEntry,
  findReferences,
  type Mention,
  mentionsOf,
  type NamedUnread,
  type RefSite,
  requireSourceFile,
  requireSourceFileOrNew,
  type Store,
  spliceLines,
} from "../store.ts";
import { withWriteLock } from "../write-lock.ts";
import { beginning, programFile } from "../write-program.ts";
import { compareQNames, type Draft, onDisk } from "./commit.ts";
import {
  appended,
  bodyOf,
  definitionText,
  headerItems,
  headerOf,
  isDefinitionName,
  nameSites,
  removedPlace,
  renameCapture,
  respell,
  type Written,
  withoutDefinitions,
} from "./definition-text.ts";
import type { EditReport, RemovedNames } from "./edit-report.ts";
import { enforceLock } from "./locks.ts";
import {
  authorOf,
  type DefSpec,
  type LogOptions,
  type RawOp,
  type WriteOptions,
} from "./op-log.ts";
import { overwriteIn } from "./overwrite.ts";
import { definitionGiven, logged, textLogged } from "./written-text.ts";

/** `file` is the one the definition goes to, which only a program directory has a choice of. */
export function addDef(
  path: string,
  layer: string,
  name: string,
  body: string,
  { file, ...options }: WriteOptions & { file?: string } = {},
): EditReport<"add"> {
  requireSourceFileOrNew(path);
  if (file !== undefined && existsSync(path) && !isProgramDirectory(path)) {
    throw new Error(
      `add rejected: ${path} is a program in one file, so it has no "${file}" to add to; nothing was written`,
    );
  }
  const spec = { layer, name, body, ...(file === undefined ? {} : { file }) };
  return addDefs(path, [spec], options);
}

/** Adds `defs` as one op, reported as the add of the first. */
export function addDefs(
  path: string,
  defs: readonly [DefSpec, ...DefSpec[]],
  options: LogOptions = {},
): EditReport<"add"> {
  enforceLock(path, `${defs[0].layer}.${defs[0].name}`, authorOf(options.author));
  const inDirectory = defs.some((d) => d.file !== undefined);
  return withWriteLock(path, () =>
    beginning(path, { inDirectory }, (began) => ({
      ...addIn(onDisk(path, options), defs),
      ...began,
    })),
  );
}

export function addIn(draft: Draft, defs: readonly [DefSpec, ...DefSpec[]]): EditReport<"add"> {
  const { path, author } = draft;
  for (const d of defs) {
    if (!isDefinitionName(d.name)) {
      throw new Error(
        `add rejected: "${d.name}" is not one identifier, so it cannot name a definition (a tile's clauses and a type's parameters go at the start of the body); nothing was written`,
      );
    }
  }
  const qname = `${defs[0].layer}.${defs[0].name}`;
  enforceLock(path, qname, author);
  const store = draft.load();
  for (const d of defs) {
    const there = findEntry(store, `${d.layer}.${d.name}`);
    if (there === undefined || there.def !== undefined) continue;
    throw new Error(
      `add rejected: ${d.layer}.${d.name} is in the program and ${describeFault(there.error)}. Write it again with replace; nothing was written`,
    );
  }
  const files = splitFiles(store.source);
  const stated = ({ layer, name, body, file }: DefSpec): DefSpec => ({
    ...logged(
      layer,
      name,
      definitionGiven({ layer, name, given: body }, "add", () => "= "),
    ),
    ...(files === undefined ? {} : { file: targetFile(path, file, files) }),
  });
  const [first, ...others] = defs;
  const main = stated(first);
  const rest = others.map(stated);
  let next = store.source;
  for (const file of new Set([main, ...rest].map((d) => d.file))) {
    const here = [main, ...rest].filter((d) => d.file === file);
    const isNew = file !== undefined && !files?.some((f) => f.path === file);
    next = rewriteFile(next, file, (held) => {
      const { text, breaks } = appended(held, here.map(textLogged));
      for (const [i, d] of here.entries()) {
        d.breaks = breaks[i]!;
        if (isNew) d.created = true;
      }
      return text;
    });
  }
  const committed = draft.commit(next, {
    verb: "add",
    only: defs.map((d) => `${d.layer}.${d.name}`),
    op: () => ({ op: "add", ...main, ...(rest.length > 0 ? { with: rest } : {}) }),
  });
  return { op: "add", qname, ...committed };
}

/** The file of the program directory `path` an `add` that names `file` writes to. */
function targetFile(
  path: string,
  file: string | undefined,
  files: readonly { path: string }[],
): string {
  if (file !== undefined) return programFile(file);
  const have = files.length === 0 ? "it has none yet" : files.map((f) => f.path).join(", ");
  throw new Error(
    `add rejected: ${path} is a program in several files, so name the \`file\` the definition goes to (${have}), or a new one; nothing was written`,
  );
}

export function replaceDef(
  path: string,
  qname: string,
  body: string,
  options: LogOptions = {},
): EditReport<"replace"> {
  requireSourceFile(path);
  enforceLock(path, qname, authorOf(options.author));
  return withWriteLock(path, () => replaceIn(onDisk(path, options), qname, body));
}

export function replaceIn(draft: Draft, qname: string, body: string): EditReport<"replace"> {
  enforceLock(draft.path, qname, draft.author);
  const store = draft.load();
  const entry = entryOf(store, qname);
  const { layer, name } = entry;
  const text = definitionGiven({ layer, name, given: body }, "replace", () =>
    headerOf(store, entry, "replace"),
  );
  const committed = overwriteIn(draft, entry, text, { op: "replace" });
  const now = headerItems(draft.load().byQName.get(qname)?.def);
  const dropped = headerItems(entry.def).filter((item) => !now.includes(item));
  return { op: "replace", qname, ...committed, dropped };
}

/** The definition an op is for, which may be one that does not parse. */
function entryOf(store: Store, qname: string): DefEntry | NamedUnread {
  const entry = findEntry(store, qname);
  if (entry === undefined) throw new Error(`Definition "${qname}" not found`);
  return entry;
}

export const CASCADE_HELP =
  "also remove its dependents: every definition that references it, directly or transitively, which can include the app (an effect declared under a standard effect's name has none, and its uses become the built-in's)";

/**
 * The references that name nothing once `qname` is removed. A standard effect needs no
 * declaration, so the uses of a declaration under its name are the built-in's without it.
 */
function dependents(store: Store, qname: string): RefSite[] {
  return becomesBuiltin(store, qname) ? [] : findReferences(store, qname);
}

function becomesBuiltin(store: Store, qname: string): boolean {
  const entry = findEntry(store, qname);
  return entry?.layer === "effect" && BUILTIN_EFFECTS.has(entry.name);
}

/** Why `what` cannot be done while the definitions of `mentions` do not parse; none for no mention. */
function undecided(what: string, mentions: readonly Mention[]): string | undefined {
  if (mentions.length === 0) return undefined;
  const sites = mentions.map((m) => `${m.label}:${describeSite(m)}`).join(", ");
  return `${what}: it may be referred to in what does not parse (${sites}). Write that again with replace first`;
}

/** Removes `qname`, plus everything that references it when `cascade`. */
export function removeDef(
  path: string,
  qname: string,
  cascade: boolean,
  options: LogOptions = {},
): EditReport<"remove"> {
  return removeDefs(path, [qname], cascade, options);
}

/**
 * Removes the definitions `qnames` names as one op, plus everything that references them when
 * `cascade`. Without it, a reference from outside them refuses the op.
 */
export function removeDefs(
  path: string,
  qnames: readonly string[],
  cascade: boolean,
  options: LogOptions = {},
): EditReport<"remove"> {
  requireSourceFile(path);
  const [first, ...rest] = new Set(qnames);
  if (first === undefined) throw new Error("remove rejected: no definition is named");
  const requested: RemovedNames = [first, ...rest];
  for (const q of requested) enforceLock(path, q, authorOf(options.author));
  return withWriteLock(path, () => removeIn(onDisk(path, options), requested, cascade));
}

export function removeIn(
  draft: Draft,
  requested: RemovedNames,
  cascade: boolean,
  written?: ReadonlyMap<string, Written>,
): EditReport<"remove"> {
  for (const q of requested) enforceLock(draft.path, q, draft.author);
  const store = draft.load();
  for (const q of requested) entryOf(store, q);
  const taken = new Set<string>(requested);
  if (!cascade && draft.settlesEach) {
    const refs = requested
      .flatMap((q) => dependents(store, q))
      .filter((r) => !taken.has(r.qname))
      .sort(compareSites);
    if (refs.length > 0) {
      const summary = refs
        .slice(0, 5)
        .map((r) => `${r.qname}:${describeSite(r)}`)
        .join(", ");
      throw new Error(
        `Cannot remove ${requested.join(", ")}: ${refs.length} references (${summary}). Name what refers to it in the same remove, or re-run with --cascade.`,
      );
    }
  }
  if (!cascade) return removeSetIn(draft, requested, cascade, written);
  // A `Set` is walked in insertion order, additions made on the way included.
  for (const q of taken) for (const r of dependents(store, q)) taken.add(r.qname);
  const cascaded = [...taken].slice(requested.length).sort(compareQNames);
  const report = removeSetIn(draft, [...requested, ...cascaded], cascade);
  return { ...report, cascaded };
}

/**
 * Removes exactly `set`, rejecting it when anything outside it references a member. A member goes
 * with all that an add wrote for it, as `written` says.
 */
export function removeSetIn(
  draft: Draft,
  set: RemovedNames,
  cascade: boolean,
  written?: ReadonlyMap<string, Written>,
): EditReport<"remove"> {
  enforceLock(draft.path, set[0], draft.author);
  const store = draft.load();
  const missing = set.filter((q) => findEntry(store, q) === undefined);
  if (missing.length > 0) {
    throw new Error(
      `remove rejected: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} no longer in the program; nothing was written`,
    );
  }
  const members = new Set<string>(set);
  const mentions = set
    .filter((q) => !becomesBuiltin(store, q))
    .flatMap((q) => mentionsOf(store, q))
    .filter((m) => m.qname === undefined || !members.has(m.qname));
  const mentioned = undecided(`Cannot remove ${set.join(", ")}`, mentions);
  if (mentioned !== undefined) throw new Error(`${mentioned}, or remove it too`);
  const dangling = new Set<string>();
  // What a later op of a bundle does not mend, the validation of what they all leave refuses.
  for (const q of draft.settlesEach ? set : []) {
    for (const r of dependents(store, q)) {
      if (!members.has(r.qname)) dangling.add(`${r.qname} references ${q}`);
    }
  }
  if (dangling.size > 0) {
    throw new Error(
      `remove rejected: ${[...dangling].sort().join("; ")}, outside the definitions being removed (${set.join(", ")}); nothing was written`,
    );
  }
  const { source: next, cuts } = withoutDefinitions(store, set, written);
  const [main, ...rest] = cuts.map((cut) => ({
    layer: cut.entry.layer,
    name: cut.entry.name,
    body: bodyOf(store, cut.entry),
    text: cut.text,
    ...removedPlace(store, cut),
  }));
  if (main === undefined) throw new Error("remove rejected: nothing to remove");
  const committed = draft.commit(next, {
    verb: "remove",
    op: () => ({
      op: "remove",
      layer: main.layer,
      name: main.name,
      cascade,
      ...(cascade || rest.length > 0 ? { removed: [...set] } : {}),
      bodies: [main, ...rest],
    }),
  });
  return { op: "remove", qname: set[0], ...committed, removed: set, cascaded: [] };
}

export function renameDef(
  path: string,
  qname: string,
  newName: string,
  options: LogOptions = {},
): EditReport<"rename"> {
  requireSourceFile(path);
  enforceLock(path, qname, authorOf(options.author));
  return withWriteLock(path, () => renameIn(onDisk(path, options), qname, newName));
}

export function renameIn(draft: Draft, qname: string, newName: string): EditReport<"rename"> {
  enforceLock(draft.path, qname, draft.author);
  const store = draft.load();
  const entry = entryOf(store, qname);
  if (entry.def === undefined) {
    throw new Error(
      `Cannot rename ${qname}: it ${describeFault(entry.error)}. Write it again with replace first`,
    );
  }
  const { layer, name: old } = entry;
  const op: RawOp = { op: "rename", layer, name: old, newName };
  if (old === newName) return { op: "rename", qname, newName, ...draft.log(op) };
  if (findEntry(store, `${entry.layer}.${newName}`) !== undefined) {
    throw new Error(`Cannot rename ${qname}: ${entry.layer}.${newName} already exists`);
  }
  const mentioned = undecided(`Cannot rename ${qname}`, mentionsOf(store, qname));
  if (mentioned !== undefined) throw new Error(mentioned);

  const { own, refs, unpositioned } = nameSites(store, entry);
  if (unpositioned.length > 0) {
    throw new Error(
      `Cannot rename ${qname}: it is named in a position with no rewritable identifier (${unpositioned.join(", ")}). Edit those definitions first.`,
    );
  }
  if (own === undefined) {
    throw new Error(`rename aborted: cannot locate "${old}" as the token after its keyword`);
  }

  const lines = respell(store.lines, [own, ...refs], old, newName, "rename");
  let next = store.source;
  for (const line of new Set([own, ...refs].map((p) => p.line))) {
    next = spliceLines(next, line, line, lines.slice(line - 1, line));
  }
  // The new name can already mean something where a read is rewritten (a program tile, a builtin,
  // a binding in scope), or already be written where it would come to mean this definition.
  const captured = renameCapture(store, entry, refs, [own, ...refs], next, newName);
  if (captured) throw new Error(`Cannot rename ${qname} to ${newName}: ${captured}`);
  const renamed = { layer, from: old, to: newName };
  const committed = draft.commit(next, { verb: "rename", op: () => op, renamed });
  return { op: "rename", qname, newName, ...committed };
}

export function editDef(
  path: string,
  qname: string,
  patch: unknown,
  options: WriteOptions = {},
): EditReport<"edit"> {
  requireSourceFile(path);
  enforceLock(path, qname, authorOf(options.author));
  return withWriteLock(path, () => editIn(onDisk(path, options), qname, patch));
}

export function editIn(draft: Draft, qname: string, patch: unknown): EditReport<"edit"> {
  enforceLock(draft.path, qname, draft.author);
  const store = draft.load();
  const entry = entryOf(store, qname);
  const lines = definitionText(store, entry).split("\n");
  const text = patchedLines(lines, qname, patch).join("\n").trim();
  const committed = overwriteIn(draft, entry, text, { op: "edit", patch });
  return { op: "edit", qname, ...committed };
}

export function patchedLines(target: readonly string[], qname: string, patch: unknown): string[] {
  if (isFindReplacePatch(patch)) {
    return replaceFirst(target.join("\n"), patch.find, patch.replace, `in ${qname}`).split("\n");
  }
  if (!isPerLinePatch(patch)) {
    throw new Error(
      `edit rejected: patch must be {find,replace} or {body:<n>: "replace 'a' -> 'b'"}`,
    );
  }
  const updated = target.slice();
  for (const [key, instruction] of Object.entries(patch)) {
    const m = /^body:(\d+)$/.exec(key);
    if (!m) throw new Error(`edit rejected: unknown patch key "${key}"`);
    const lineIdx = Number.parseInt(m[1]!, 10) - 1;
    const repl = /^replace\s+'([^']*)'\s*->\s*'([^']*)'$/.exec(String(instruction));
    if (!repl) throw new Error(`edit rejected: cannot parse instruction "${instruction}"`);
    const [, from, to] = repl;
    const cur = updated[lineIdx];
    if (cur === undefined) throw new Error(`edit rejected: body line ${lineIdx + 1} out of range`);
    updated[lineIdx] = replaceFirst(cur, from!, to!, `on body line ${lineIdx + 1} of ${qname}`);
  }
  return updated;
}

function replaceFirst(text: string, from: string, to: string, where: string): string {
  if (!text.includes(from)) {
    throw new Error(`edit rejected: ${JSON.stringify(from)} not present ${where}`);
  }
  return text.replace(from, () => to);
}

function isFindReplacePatch(p: unknown): p is { find: string; replace: string } {
  return (
    typeof p === "object" &&
    p !== null &&
    typeof (p as { find?: unknown }).find === "string" &&
    typeof (p as { replace?: unknown }).replace === "string"
  );
}

function isPerLinePatch(p: unknown): p is Record<string, string> {
  if (typeof p !== "object" || p === null) return false;
  const keys = Object.keys(p);
  return keys.length > 0 && keys.every((k) => k.startsWith("body:"));
}
