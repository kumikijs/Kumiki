import type { OpLogEntry } from "./op-log.ts";
import { partsOf, textLogged } from "./written-text.ts";

/**
 * The name `qname` has after the ops from `from` on, following renames, and the last of them that
 * removed it, unless a later one put a definition of that name back.
 */
export function trail(
  log: readonly OpLogEntry[],
  from: number,
  qname: string,
): { now: string; removedAt: number | undefined } {
  let now = qname;
  let removedAt: number | undefined;
  for (let i = from; i < log.length; i++) {
    const e = log[i]!;
    const renamed = renamedBy(e);
    if (renamed?.from === now) now = renamed.to;
    else if (e.op === "remove" && vacates(e, now)) removedAt = i;
    else if (fills(e, now)) removedAt = undefined;
  }
  return { now, removedAt };
}

export function renamedBy(op: OpLogEntry): { from: string; to: string } | undefined {
  if (op.op !== "rename" || op.newName === undefined || op.newName === op.name) return undefined;
  return { from: `${op.layer}.${op.name}`, to: `${op.layer}.${op.newName}` };
}

function vacates(op: OpLogEntry, qname: string): boolean {
  const removes =
    op.op === "remove" &&
    (`${op.layer}.${op.name}` === qname || op.removed?.includes(qname) === true);
  return removes || renamedBy(op)?.from === qname;
}

function fills(op: OpLogEntry, qname: string): boolean {
  const adds =
    op.op === "add" &&
    (`${op.layer}.${op.name}` === qname ||
      op.with?.some((d) => `${d.layer}.${d.name}` === qname) === true);
  return adds || renamedBy(op)?.to === qname;
}

/** Where the log undoes its `remove` at `removedAt`, putting `qname` back: each time, latest first. */
function restoresOf(log: readonly OpLogEntry[], removedAt: number, qname: string): number[] {
  const id = log[removedAt]!["op-id"];
  const undoes = (e: OpLogEntry): boolean =>
    e.reverts !== undefined && e.reverts === id && fills(e, qname);
  return log.flatMap((e, i) => (i > removedAt && undoes(e) ? [i] : [])).reverse();
}

/** The `remove` the op at `restoredAt` undoes, when it is one that took `qname`. */
function undoneRemove(
  log: readonly OpLogEntry[],
  restoredAt: number,
  qname: string,
): number | undefined {
  const id = log[restoredAt]!.reverts;
  if (id === undefined) return undefined;
  const i = log.findIndex((e) => e["op-id"] === id);
  if (i < 0 || i >= restoredAt || log[i]!.op !== "remove") return undefined;
  return vacates(log[i]!, qname) ? i : undefined;
}

/** Walks the log backwards from `end`, yielding each op with the name `qname` had at that point. */
export function* namesBack(
  log: readonly OpLogEntry[],
  end: number,
  qname: string,
  held: boolean,
): Generator<[OpLogEntry, string]> {
  let current = qname;
  let known = held;
  for (let i = end - 1; i >= 0; i--) {
    const e = log[i]!;
    if (known && vacates(e, current)) return;
    yield [e, current];
    const renamed = renamedBy(e);
    if (renamed?.to === current) {
      current = renamed.from;
      known = true;
    } else if (fills(e, current)) {
      const removedAt = undoneRemove(log, i, current);
      if (removedAt === undefined) return;
      yield [log[removedAt]!, current];
      known = true;
      i = removedAt;
    } else if (namesDef(e, current)) {
      known = true;
    }
  }
}

/**
 * The name the definition `qname` was after the op at `idx` has now, or the op that ended it. A
 * `remove` undone more than once put it back more than once: the latest one still there is it.
 */
export function nameNow(
  log: readonly OpLogEntry[],
  idx: number,
  qname: string,
  ended: Map<string, OpLogEntry> = new Map(),
): { now: string } | { endedBy: OpLogEntry } {
  let current = qname;
  for (let i = idx + 1; i < log.length; i++) {
    const e = log[i]!;
    const renamed = renamedBy(e);
    if (renamed?.from === current) {
      current = renamed.to;
    } else if (vacates(e, current)) {
      return nameAfterRestore(log, i, current, ended);
    } else if (fills(e, current)) {
      return { endedBy: e };
    }
  }
  return { now: current };
}

/** `nameNow` past the `remove` at `removedAt`. `ended` keeps the answer of each remove that has none. */
function nameAfterRestore(
  log: readonly OpLogEntry[],
  removedAt: number,
  qname: string,
  ended: Map<string, OpLogEntry>,
): { now: string } | { endedBy: OpLogEntry } {
  const key = `${removedAt} ${qname}`;
  const known = ended.get(key);
  if (known) return { endedBy: known };
  let endedBy: OpLogEntry | undefined;
  for (const at of restoresOf(log, removedAt, qname)) {
    const name = nameNow(log, at, qname, ended);
    if ("now" in name) return name;
    endedBy ??= name.endedBy;
  }
  endedBy ??= log[removedAt]!;
  ended.set(key, endedBy);
  return { endedBy };
}

/** Whether `op` names `qname`: as its own definition, in a cascade's `removed`, or in a restore's `with`. */
export function namesDef(op: OpLogEntry, qname: string): boolean {
  return (
    `${op.layer}.${op.name}` === qname ||
    op.removed?.includes(qname) === true ||
    op.with?.some((d) => `${d.layer}.${d.name}` === qname) === true
  );
}

/** The comment that the ops of `log` left after the definition now named `qname`: the last one of them. */
export function tailLeft(log: readonly OpLogEntry[], qname: string): string | undefined {
  for (const [e, current] of namesBack(log, log.length, qname, true)) {
    for (const { layer, name, body, text } of [e, ...(e.with ?? [])]) {
      if (body === undefined || `${layer}.${name}` !== current) continue;
      const { tail } = partsOf(
        textLogged({ layer, name, body, ...(text === undefined ? {} : { text }) }),
      );
      if (tail !== "") return tail;
    }
  }
  return undefined;
}
