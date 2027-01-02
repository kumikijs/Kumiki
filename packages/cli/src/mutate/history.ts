import { loadSource, requireSourceFile } from "../store.ts";
import { withWriteLock } from "../write-lock.ts";
import { Bundle } from "./bundle.ts";
import { type Committed, type Draft, onDisk } from "./commit.ts";
import { nameSites, respell, splitQname, type Written } from "./definition-text.ts";
import type { RevertAllReport, RevertReport } from "./edit-report.ts";
import { nameNow, namesBack, namesDef, renamedBy, trail } from "./log-names.ts";
import {
  type DefSpec,
  entriesOf,
  type OpLogEntry,
  type OpLogOptions,
  readOpLog,
  type WriteOptions,
} from "./op-log.ts";
import { type Place, type RestoredDef, replaceTextIn, restoreIn } from "./restore.ts";
import { addIn, patchedLines, removeIn, removeSetIn, renameIn, replaceIn } from "./verbs.ts";
import { assemble, definitionGiven, isWholeDefinition, textLogged } from "./written-text.ts";

/** Undoes the op `opId` as one write of its own. */
export function patchRevert(path: string, opId: string, options: WriteOptions = {}): RevertReport {
  requireSourceFile(path);
  return withWriteLock(path, () => {
    const log = readOpLog(path, options);
    // The commit reads the log again under this lock: a line it skips is the one handed over here.
    const draft = onDisk(path, {
      reverts: opId,
      ...(options.author && { author: options.author }),
    });
    const { opId: own, remaining } = revertIn(draft, log, opId);
    return { reverted: opId, opId: own, remaining };
  });
}

/**
 * Undoes the ops `opIds` as one write, the latest first: each sees the program as the reverts before
 * it leave it, and what they leave together is validated once.
 */
export function patchRevertAll(
  path: string,
  opIds: readonly string[],
  options: WriteOptions = {},
): RevertAllReport {
  const [first, ...rest] = new Set(opIds);
  if (first === undefined) throw new Error("patch revert: no op-id is named");
  if (rest.length === 0) {
    const { remaining, ...reverted } = patchRevert(path, first, options);
    return { reverts: [reverted], remaining };
  }
  requireSourceFile(path);
  return withWriteLock(path, () => {
    const log = readOpLog(path, options);
    const placed = [first, ...rest].map((id) => ({ id, at: indexOfOp(log, id) }));
    const bundle = new Bundle(path, "patch revert", options.author);
    const reverts = placed
      .sort((a, b) => b.at - a.at)
      .map(({ id }) => {
        const run = (draft: Draft): Committed =>
          revertIn(draft, [...log, ...entriesOf(bundle.records, log.at(-1))], id);
        return { reverted: id, opId: bundle.run(`revert of ${id}`, run, id).opId };
      });
    return { reverts, remaining: bundle.write({}) };
  });
}

function indexOfOp(log: readonly OpLogEntry[], opId: string): number {
  const idx = log.findIndex((e) => e["op-id"] === opId);
  if (idx === -1) throw new Error(`patch revert: op-id "${opId}" not found in log`);
  return idx;
}

/** Undoes the op `opId` of `log` in `draft`, whose program is the one `log` led to. */
function revertIn(draft: Draft, log: OpLogEntry[], opId: string): Committed {
  const idx = indexOfOp(log, opId);
  const target = log[idx]!;
  const own = `${target.layer}.${target.name}`;
  const namesNow = (did: string, qnames: readonly string[]): string[] => {
    const followed = qnames.map((q) => ({ q, ...nameNow(log, idx, q) }));
    const gone = followed.flatMap((f) => ("endedBy" in f ? [{ q: f.q, by: f.endedBy }] : []));
    if (gone.length > 0) {
      const how = gone.map(({ q, by }) =>
        by.op === "remove"
          ? `${by["op-id"]} removed ${q}`
          : `${by["op-id"]} gave ${q} to another definition`,
      );
      throw new Error(
        `patch revert: ${opId} ${did} ${gone.map((g) => g.q).join(", ")}, which ${gone.length === 1 ? "is" : "are"} no longer in the program: ${how.join(", ")}; nothing was written`,
      );
    }
    return followed.map((f) => ("now" in f ? f.now : f.q));
  };
  const nameOf = (did: string, qname: string): string => namesNow(did, [qname])[0]!;
  switch (target.op) {
    case "add": {
      const { body = "", with: others = [] } = target;
      const added = [{ ...target, body }, ...others];
      const names = namesNow(
        "added",
        added.map((d) => `${d.layer}.${d.name}`),
      );
      const written = new Map(names.flatMap((q, i) => writtenAs(added[i]!, q)));
      const [main, ...rest] = names;
      if (target.with === undefined) return removeIn(draft, [main!], false, written);
      return removeSetIn(draft, [main!, ...rest], true, written);
    }
    case "remove": {
      const placed = placedDefs(log, idx);
      if (placed !== undefined) return restoreIn(draft, placed);
      return addIn(draft, removedDefs(log, idx, opId));
    }
    case "replace": {
      const prev = recordedPrev(target) ?? priorBody(log, idx, target.layer, target.name);
      if (prev === undefined) throw new Error(`patch revert: no prior body found for ${own}`);
      const now = nameOf("replaced", own);
      return writeBack(draft, prev, now, target);
    }
    case "edit": {
      const prev = recordedPrev(target) ?? priorBody(log, idx, target.layer, target.name);
      if (prev === undefined) {
        throw new Error(`patch revert: cannot reconstruct prior body for edit of ${own}`);
      }
      const now = nameOf("edited", own);
      return writeBack(draft, prev, now, target);
    }
    case "rename": {
      if (!target.newName) throw new Error("patch revert: rename op missing newName");
      const now = nameOf(`renamed ${own} to`, `${target.layer}.${target.newName}`);
      return renameIn(draft, now, target.name);
    }
    default:
      throw new Error(`patch revert: unsupported op kind "${target.op}"`);
  }
}

/** What an `add` put in its file for the definition now named `qname`, when it logged that. */
function writtenAs(spec: DefSpec, qname: string): [[string, Written]] | [] {
  const { layer, name, breaks, created } = spec;
  if (breaks === undefined) return [];
  try {
    const text = textFor({ layer, name, text: textLogged(spec) }, qname);
    return [[qname, { text, breaks, created }]];
  } catch {
    // Without the text, what goes is the definition alone.
    return [];
  }
}

/**
 * The definitions a `remove` deleted, each with where it goes back; `undefined` when the remove did
 * not record their text.
 */
function placedDefs(log: OpLogEntry[], idx: number): [RestoredDef, ...RestoredDef[]] | undefined {
  const recorded = log[idx]!.bodies ?? [];
  const members = new Set(recorded.map((d) => `${d.layer}.${d.name}`));
  const placed: RestoredDef[] = [];
  for (const { layer, name, body, file, text, after, gap, last, beside } of recorded) {
    if (text === undefined || gap === undefined) return undefined;
    // A member goes back with it, so the one it followed is in the file by then.
    const places =
      after !== undefined && members.has(after)
        ? [{ after, gap }]
        : placesFrom(log, idx, after, gap);
    placed.push({
      layer,
      name,
      body,
      ...(file === undefined ? {} : { file }),
      text,
      last: last === true,
      ...(beside === undefined ? {} : { beside }),
      places,
    });
  }
  const [first, ...rest] = placed;
  return first === undefined ? undefined : [first, ...rest];
}

/**
 * Where a definition goes back, best first: `gap` lines after the one it followed, under the name
 * renames have given that one since. Then, for when that one is gone too, where it stood, as the
 * remove that took it recorded, with the lines before it added to `gap`; and so on.
 */
function placesFrom(
  log: readonly OpLogEntry[],
  idx: number,
  after: string | undefined,
  gap: number,
): Place[] {
  const places: Place[] = [];
  // A log written by hand can name the ones followed in a circle.
  const seen = new Set<string>();
  let at = idx;
  let followed = after;
  let lines = gap;
  while (followed !== undefined) {
    const { now, removedAt } = trail(log, at, followed);
    places.push({ after: now, gap: lines });
    if (removedAt === undefined) return places;
    const stood = log[removedAt]!.bodies?.find((d) => `${d.layer}.${d.name}` === now);
    const key = `${removedAt} ${now}`;
    if (stood?.text === undefined || stood.gap === undefined || seen.has(key)) return places;
    seen.add(key);
    at = removedAt;
    followed = stood.after;
    lines += stood.gap;
  }
  places.push({ gap: lines });
  return places;
}

function removedDefs(
  log: OpLogEntry[],
  idx: number,
  opId: string,
): readonly [DefSpec, ...DefSpec[]] {
  const target = log[idx]!;
  const [recorded, ...others] = target.bodies ?? [];
  if (recorded !== undefined) return [bodyAlone(recorded), ...others.map(bodyAlone)];
  if (target.cascade === true && target.removed === undefined) {
    throw new Error(
      `patch revert: ${opId} is a cascade that does not record what it removed, so what to restore is unknown; nothing was written`,
    );
  }
  const removed = target.removed ?? [`${target.layer}.${target.name}`];
  const defs: DefSpec[] = [];
  const missing: string[] = [];
  for (const q of removed) {
    const [layer, name] = splitQname(q);
    const logged = priorBody(log, idx, layer, name);
    if (logged === undefined) missing.push(q);
    else defs.push(bodyAlone({ ...logged, layer, name, body: bodyFor(logged, q) }));
  }
  const [first, ...rest] = defs;
  if (missing.length > 0 || first === undefined) {
    throw new Error(
      `patch revert: cannot reconstruct the body of ${missing.join(", ")} removed by ${opId}; nothing was written`,
    );
  }
  return [first, ...rest];
}

/** A definition as a version that logged only bodies recorded it. */
type DefBody = Omit<DefSpec, "text" | "breaks" | "created">;

const bodyAlone = ({ layer, name, body, file }: DefSpec): DefBody => ({
  layer,
  name,
  body,
  ...(file === undefined ? {} : { file }),
});

/** What a write of the logged body is given, under the name its definition has now. */
function bodyFor({ layer, name: from, body }: DefBody, qname: string): string {
  const [, to] = splitQname(qname);
  if (from === to) return body;
  const text = definitionGiven({ layer, name: from, given: body }, "patch revert", () => "= ");
  return respelled(layer, from, text, to, "body");
}

/** A definition's text as the log recorded it, under the name the definition had then. */
type DefText = { layer: string; name: string; text: string };

/** The logged text, respelled for the name its definition has now. */
function textFor(logged: DefText, qname: string): string {
  const { layer, name: from, text } = logged;
  const [, to] = splitQname(qname);
  return from === to ? text : respelled(layer, from, text, to, "text");
}

/** `text`, holding `layer.from` alone, with that name spelled `to` where a rename respells it. */
function respelled(layer: string, from: string, text: string, to: string, what: string): string {
  const alone = loadSource(text);
  const entry = alone.byQName.get(`${layer}.${from}`);
  const sites = entry === undefined ? undefined : nameSites(alone, entry);
  if (sites?.own === undefined || sites.unpositioned.length > 0) {
    throw new Error(
      `patch revert: cannot rename ${layer}.${from} to ${to} in the ${what} the log recorded for it; nothing was written`,
    );
  }
  return respell(alone.lines, [sites.own, ...sites.refs], from, to, "patch revert").join("\n");
}

/**
 * What a `replace` or an `edit` recorded its definition was before it, under the name it had then:
 * its text, or its body when an earlier version logged that instead.
 */
function recordedPrev(op: OpLogEntry): DefBody | DefText | undefined {
  const { layer, name, prev } = op;
  if (prev === undefined) return undefined;
  return isWholeDefinition(layer, name, prev)
    ? { layer, name, text: prev }
    : { layer, name, body: prev };
}

/** Writes back what the log recorded `op` replaced, for the definition now named `qname`. */
function writeBack(
  draft: Draft,
  prev: DefBody | DefText,
  qname: string,
  op: OpLogEntry,
): Committed {
  if ("text" in prev) {
    return replaceTextIn(draft, qname, textFor(prev, qname), textWritten(op, prev));
  }
  return replaceIn(draft, qname, bodyFor(prev, qname));
}

/** The text `op` wrote in place of the definition whose text was `prev`, as far as the log says. */
function textWritten(op: OpLogEntry, prev: DefText): string | undefined {
  const { layer, name, body, text } = op;
  if (text !== undefined) return text;
  if (op.op === "replace") return body === undefined ? undefined : assemble(layer, name, body);
  // An earlier version logged an `edit` by its patch alone.
  try {
    return patchedLines(prev.text.split("\n"), `${layer}.${name}`, op.patch).join("\n");
  } catch {
    return undefined;
  }
}

function priorBody(
  log: OpLogEntry[],
  idx: number,
  layer: string,
  name: string,
): DefBody | undefined {
  for (const [e, current] of namesBack(log, idx, `${layer}.${name}`, true)) {
    if (`${e.layer}.${e.name}` === current && typeof e.body === "string") {
      return { layer: e.layer, name: e.name, body: e.body };
    }
    const restored = e.with?.find((d) => `${d.layer}.${d.name}` === current);
    if (restored) return bodyAlone(restored);
  }
  return undefined;
}

export function viewHistory(path: string, qname: string, options: OpLogOptions = {}): OpLogEntry[] {
  const log = readOpLog(path, options);
  const followed = new Set<OpLogEntry>();
  for (const [e, current] of namesBack(log, log.length, qname, false)) {
    if (namesDef(e, current) || renamedBy(e)?.to === current) followed.add(e);
  }
  return log.filter((e) => namesDef(e, qname) || followed.has(e));
}
