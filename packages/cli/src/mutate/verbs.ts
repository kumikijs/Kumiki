import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { BUILTIN_EFFECTS, rewriteFile, splitFiles } from "@kumikijs/compiler";
import { isProgramDirectory, programFilePaths } from "@kumikijs/compiler/node";
import {
  compareSites,
  describeSite,
  findReferences,
  load,
  type RefSite,
  requireSourceFile,
  type Store,
  spliceLines,
} from "../store.ts";
import { messageOf } from "../text.ts";
import { atomicWriteFileSync, withWriteLock } from "../write-lock.ts";
import { programFile } from "../write-program.ts";
import { commit, compareQNames } from "./commit.ts";
import {
  appended,
  assemble,
  bodyOf,
  definitionText,
  headerItems,
  headerOf,
  isDefinitionName,
  nameSites,
  removedPlace,
  renameCapture,
  respell,
  withHeader,
  withoutDefinitions,
  withText,
} from "./definition-text.ts";
import type { EditReport, RemovedNames } from "./edit-report.ts";
import { enforceLock } from "./locks.ts";
import {
  type DefSpec,
  type LogOptions,
  logOp,
  type OpLogOptions,
  opLogPath,
  opShapeProblem,
  type RawOp,
} from "./op-log.ts";

/** `file` is the one the definition goes to, which only a program directory has a choice of. */
export function addDef(
  path: string,
  layer: string,
  name: string,
  body: string,
  { file, ...options }: OpLogOptions & { file?: string } = {},
): EditReport<"add"> {
  requireSourceFile(path);
  if (file !== undefined && !isProgramDirectory(path)) {
    throw new Error(
      `add rejected: ${path} is a program in one file, so it has no "${file}" to add to; nothing was written`,
    );
  }
  const spec = { layer, name, body, ...(file === undefined ? {} : { file }) };
  return { op: "add", qname: `${layer}.${name}`, opId: addDefs(path, [spec], options) };
}

/** Adds `defs` as one op, and returns its id. */
export function addDefs(
  path: string,
  defs: readonly [DefSpec, ...DefSpec[]],
  options: LogOptions = {},
): string {
  enforceLock(path, `${defs[0].layer}.${defs[0].name}`);
  return withWriteLock(path, () => addDefsLocked(path, defs, options));
}

function addDefsLocked(
  path: string,
  defs: readonly [DefSpec, ...DefSpec[]],
  options: LogOptions,
): string {
  for (const d of defs) {
    if (!isDefinitionName(d.name)) {
      throw new Error(
        `add rejected: "${d.name}" is not one identifier, so it cannot name a definition (a tile's clauses and a type's parameters go at the start of the body); nothing was written`,
      );
    }
  }
  enforceLock(path, `${defs[0].layer}.${defs[0].name}`);
  const { source: src } = load(path);
  const files = splitFiles(src);
  const stated = ({ layer, name, body, file }: DefSpec): DefSpec => ({
    layer,
    name,
    body: withHeader(layer, body, () => "= "),
    ...(files === undefined ? {} : { file: targetFile(path, file, files) }),
  });
  const [first, ...others] = defs;
  const main = stated(first);
  const rest = others.map(stated);
  const bodiesOf = new Map<string | undefined, string[]>();
  for (const { layer, name, body, file } of [main, ...rest]) {
    const bodies = bodiesOf.get(file) ?? [];
    bodiesOf.set(file, [...bodies, assemble(layer, name, body)]);
  }
  let next = src;
  for (const [file, bodies] of bodiesOf) {
    next = rewriteFile(next, file, (text) => appended(text, bodies.join("\n\n")));
  }
  return commit(path, next, "add", () =>
    logOp(path, { op: "add", ...main, ...(rest.length > 0 ? { with: rest } : {}) }, options),
  );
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
  enforceLock(path, qname);
  return withWriteLock(path, () => replaceDefLocked(path, qname, body, options));
}

function replaceDefLocked(
  path: string,
  qname: string,
  body: string,
  options: LogOptions,
): EditReport<"replace"> {
  enforceLock(path, qname);
  const store = load(path);
  const entry = store.byQName.get(qname);
  if (!entry) throw new Error(`Definition "${qname}" not found`);
  const prev = definitionText(store, entry);
  const whole = withHeader(entry.layer, body, () => headerOf(store, entry, "replace"));
  const next = withText(store, entry, assemble(entry.layer, entry.name, whole));
  const opId = commit(
    path,
    next,
    "replace",
    () =>
      logOp(
        path,
        { op: "replace", layer: entry.layer, name: entry.name, body: whole, prev },
        options,
      ),
    qname,
  );
  const now = headerItems(load(path).byQName.get(qname)?.def);
  const dropped = headerItems(entry.def).filter((item) => !now.includes(item));
  return { op: "replace", qname, opId, dropped };
}

export const CASCADE_HELP =
  "also remove its dependents: every definition that references it, directly or transitively, which can include the app (an effect declared under a standard effect's name has none, and its uses become the built-in's)";

/**
 * The references that name nothing once `qname` is removed. A standard effect needs no
 * declaration, so the uses of a declaration under its name are the built-in's without it.
 */
function dependents(store: Store, qname: string): RefSite[] {
  const entry = store.byQName.get(qname);
  if (entry?.layer === "effect" && BUILTIN_EFFECTS.has(entry.name)) return [];
  return findReferences(store, qname);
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
  for (const q of requested) enforceLock(path, q);
  return withWriteLock(path, () => removeDefsLocked(path, requested, cascade, options));
}

function removeDefsLocked(
  path: string,
  requested: RemovedNames,
  cascade: boolean,
  options: LogOptions,
): EditReport<"remove"> {
  for (const q of requested) enforceLock(path, q);
  const store = load(path);
  const unknown = requested.find((q) => !store.byQName.has(q));
  if (unknown !== undefined) throw new Error(`Definition "${unknown}" not found`);
  const taken = new Set<string>(requested);
  if (!cascade) {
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
    return removeSetLocked(path, store, requested, cascade, options);
  }
  // A `Set` is walked in insertion order, additions made on the way included.
  for (const q of taken) for (const r of dependents(store, q)) taken.add(r.qname);
  const cascaded = [...taken].slice(requested.length).sort(compareQNames);
  const report = removeSetLocked(path, store, [...requested, ...cascaded], cascade, options);
  return { ...report, cascaded };
}

/** Removes exactly `set`, rejecting it when anything outside it references a member. */
export function removeSet(
  path: string,
  set: RemovedNames,
  cascade: boolean,
  options: LogOptions = {},
): EditReport<"remove"> {
  enforceLock(path, set[0]);
  return withWriteLock(path, () => removeSetLocked(path, load(path), set, cascade, options));
}

function removeSetLocked(
  path: string,
  store: Store,
  set: RemovedNames,
  cascade: boolean,
  options: LogOptions,
): EditReport<"remove"> {
  enforceLock(path, set[0]);
  const missing = set.filter((q) => !store.byQName.has(q));
  if (missing.length > 0) {
    throw new Error(
      `remove rejected: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} no longer in the program; nothing was written`,
    );
  }
  const members = new Set<string>(set);
  const dangling = new Set<string>();
  for (const q of set) {
    for (const r of dependents(store, q)) {
      if (!members.has(r.qname)) dangling.add(`${r.qname} references ${q}`);
    }
  }
  if (dangling.size > 0) {
    throw new Error(
      `remove rejected: ${[...dangling].sort().join("; ")}, outside the definitions being removed (${set.join(", ")}); nothing was written`,
    );
  }
  const { source: next, cuts } = withoutDefinitions(store, set);
  const [main, ...rest] = cuts.map(({ entry: e, text }) => ({
    layer: e.layer,
    name: e.name,
    body: bodyOf(store, e, "remove"),
    text,
    ...removedPlace(store, e),
  }));
  if (main === undefined) throw new Error("remove rejected: nothing to remove");
  const opId = commit(path, next, "remove", () =>
    logOp(
      path,
      {
        op: "remove",
        layer: main.layer,
        name: main.name,
        cascade,
        ...(cascade || rest.length > 0 ? { removed: [...set] } : {}),
        bodies: [main, ...rest],
      },
      options,
    ),
  );
  return { op: "remove", qname: set[0], opId, removed: set, cascaded: [] };
}

export function renameDef(
  path: string,
  qname: string,
  newName: string,
  options: LogOptions = {},
): EditReport<"rename"> {
  requireSourceFile(path);
  enforceLock(path, qname);
  return withWriteLock(path, () => renameDefLocked(path, qname, newName, options));
}

function renameDefLocked(
  path: string,
  qname: string,
  newName: string,
  options: LogOptions,
): EditReport<"rename"> {
  enforceLock(path, qname);
  const store = load(path);
  const entry = store.byQName.get(qname);
  if (!entry) throw new Error(`Definition "${qname}" not found`);
  const old = entry.name;
  const log = () => logOp(path, { op: "rename", layer: entry.layer, name: old, newName }, options);
  const report = (opId: string) => ({ op: "rename", qname, newName, opId }) as const;
  if (old === newName) return report(log());
  if (store.byQName.has(`${entry.layer}.${newName}`)) {
    throw new Error(`Cannot rename ${qname}: ${entry.layer}.${newName} already exists`);
  }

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
  return report(commit(path, next, "rename", log));
}

export function editDef(
  path: string,
  qname: string,
  patch: unknown,
  options: OpLogOptions = {},
): EditReport<"edit"> {
  requireSourceFile(path);
  enforceLock(path, qname);
  return withWriteLock(path, () => editDefLocked(path, qname, patch, options));
}

function editDefLocked(
  path: string,
  qname: string,
  patch: unknown,
  options: OpLogOptions,
): EditReport<"edit"> {
  enforceLock(path, qname);
  const store = load(path);
  const entry = store.byQName.get(qname);
  if (!entry) throw new Error(`Definition "${qname}" not found`);
  const prev = definitionText(store, entry);
  const next = withText(store, entry, patchedLines(prev.split("\n"), qname, patch).join("\n"));
  const opId = commit(
    path,
    next,
    "edit",
    () => {
      const updatedStore = load(path);
      const updatedEntry = updatedStore.byQName.get(qname);
      const newBody = updatedEntry ? bodyOf(updatedStore, updatedEntry, "edit") : undefined;
      return logOp(
        path,
        {
          op: "edit",
          layer: entry.layer,
          name: entry.name,
          patch,
          ...(newBody !== undefined ? { body: newBody } : {}),
          prev,
        },
        options,
      );
    },
    qname,
  );
  return { op: "edit", qname, opId };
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

export function patchApplyFile(
  path: string,
  opsFile: string,
  options: OpLogOptions = {},
): string[] {
  requireSourceFile(path);
  return withWriteLock(path, () => patchApplyFileLocked(path, opsFile, options));
}

function patchApplyFileLocked(path: string, opsFile: string, options: OpLogOptions): string[] {
  const original = new Map(filesOf(path).map((file) => [file, bytesOf(file)]));
  const lines = readFileSync(opsFile, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const ids: string[] = [];
  try {
    // Each op reads the log, but only the first can find a torn last line: logging the op cuts it off.
    for (const line of lines) {
      const op = JSON.parse(line) as RawOp;
      ids.push(applyOne(path, op, options));
    }
    return ids;
  } catch (e) {
    // Put back what was there before, unvalidated: it is the file as it was.
    try {
      for (const file of new Set([...original.keys(), ...filesOf(path)])) {
        putBack(file, original.get(file) ?? null);
      }
    } catch (r) {
      throw new Error(
        `patch apply rejected: ${messageOf(e)}; restoring ${path} and its op log failed too (${messageOf(r)}), so they may hold part of the bundle`,
        { cause: e },
      );
    }
    throw new Error(`patch apply rejected: ${messageOf(e)}`, { cause: e });
  }
}

/** The files a write to the program at `path` can change: its own, and its op log. */
function filesOf(path: string): string[] {
  const own = isProgramDirectory(path)
    ? programFilePaths(path).map((file) => join(path, file))
    : [path];
  return [...own, opLogPath(path)];
}

const bytesOf = (path: string): Buffer | null => (existsSync(path) ? readFileSync(path) : null);

/** Makes `path` hold `bytes` again. One that still does is not rewritten, which would make it another file. */
function putBack(path: string, bytes: Buffer | null): void {
  if (bytes === null) rmSync(path, { force: true });
  else if (!bytesOf(path)?.equals(bytes)) atomicWriteFileSync(path, bytes);
}

function applyOne(path: string, op: RawOp, options: OpLogOptions): string {
  const problem = opShapeProblem(op);
  if (problem !== undefined) throw new Error(problem);
  switch (op.op) {
    case "add":
      if (op.body === undefined) throw new Error("add op missing body");
      return addDefs(
        path,
        [
          {
            layer: op.layer,
            name: op.name,
            body: op.body,
            ...(op.file === undefined ? {} : { file: op.file }),
          },
          ...(op.with ?? []),
        ],
        options,
      );
    case "replace":
      if (op.body === undefined) throw new Error("replace op missing body");
      return replaceDef(path, `${op.layer}.${op.name}`, op.body, options).opId;
    case "edit":
      if (op.patch === undefined) throw new Error("edit op missing patch");
      return editDef(path, `${op.layer}.${op.name}`, op.patch, options).opId;
    case "rename":
      if (!op.newName) throw new Error("rename op missing newName");
      return renameDef(path, `${op.layer}.${op.name}`, op.newName, options).opId;
    case "remove": {
      const main = `${op.layer}.${op.name}`;
      if (op.removed === undefined) return removeDef(path, main, op.cascade ?? false, options).opId;
      // `opShapeProblem` checked that the recorded set starts with `main`.
      const [, ...rest] = op.removed;
      return removeSet(path, [main, ...rest], op.cascade ?? false, options).opId;
    }
    default:
      throw new Error(`unknown op kind "${op.op}"`);
  }
}
