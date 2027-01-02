import type { SlotDiff, VolatileValues } from "../episode.ts";
import type { Owned } from "./owned.ts";
import { entryAt, type PathSegment } from "./path.ts";
import type { ReducerSpec, RefinementCheck } from "./types.ts";

export type RefinementPart = {
  kind: string;
  args?: (number | string)[];
  refine: RefinementCheck;
};

export type SlotMeta = {
  value: unknown;
  /**
   * What computing the initial value threw as the app object was built, in `value`'s place. The
   * slot has no value to start from, so the app does not start.
   */
  thrown?: unknown;
  /** Computes the initial value again, for a test that gives the environment it is read from. */
  compute?: () => unknown;
  refine?: RefinementCheck;
  /** Declared `transient`: a hot update starts it at its initial value. */
  transient?: boolean;
  volatile?: boolean;
  /**
   * A key of the slot's type, compiled in for the dev server: a hot update that brings a different
   * key starts the slot at its initial value.
   */
  typeKey?: string;
  /**
   * Reads a value that the host gives as one of the slot's type, compiled in for an app that a host
   * mounts: the value built anew, or the first position that is no such value.
   */
  read?: (v: unknown) => { kind: "ok"; value: unknown } | { kind: "err"; value: RefinementFailure };
  /** Refinement predicate name + args — drives the `error` tile's message. */
  refineKind?: string;
  refineArgs?: (number | string)[];
  refineAll?: RefinementPart[];
  refineFailure?: RefinementWalk;
};

/**
 * The first predicate `v` fails, at or below `at`. With `initial`, a place of `v` that holds what
 * `initial` holds there fails none.
 */
export type RefinementWalk = (
  v: unknown,
  at?: readonly PathSegment[],
  initial?: unknown,
) => RefinementFailure | undefined;

export type RefinementStep =
  | string
  | number
  | { readonly variant: string; readonly payload?: number }
  | { readonly key: string | number }
  | { readonly entry: string | number }
  | { readonly member: string | number };

export type RefinementFailure = {
  kind: string;
  args: (number | string)[];
  path: readonly RefinementStep[];
};

export type RefinementNaming = {
  value?: unknown;
  refineKind?: string;
  refineArgs?: (number | string)[];
  refineAll?: RefinementPart[];
  refineFailure?: RefinementWalk;
};

/** The slot fields that decide whether a value is let in. */
export type SlotGate = {
  /** The declared default, which the refinements do not gate. */
  value?: unknown;
  refine?: RefinementCheck;
  refineFailure?: RefinementWalk;
};

/** Whether the slot's refinements hold for `value`, the declared default as any other. */
export function slotPasses(
  meta: SlotGate | undefined,
  value: unknown,
  at?: readonly PathSegment[],
): boolean {
  if (meta?.refineFailure) return meta.refineFailure(value, at) === undefined;
  return meta?.refine ? meta.refine(value) : true;
}

/**
 * Whether a write may leave the slot holding `value`: its refinements hold for it, but where it is
 * what the declared default is, so that a write can always put the default back.
 */
export function slotAccepts(
  meta: SlotGate | undefined,
  value: unknown,
  at?: readonly PathSegment[],
): boolean {
  if (meta?.refineFailure) return meta.refineFailure(value, at, meta.value) === undefined;
  return meta?.refine ? meta.refine(value) || value === meta.value : true;
}

/**
 * {@link slotAccepts}, for a `value` a run writes into in place: what is in it and has passed since
 * the run copied it is not asked about again.
 */
export function writesAccepted(meta: SlotGate | undefined, value: unknown, own: Owned): boolean {
  const places = unpassed(value, own);
  const accepted =
    places === null
      ? slotAccepts(meta, value)
      : places.every((place) => slotAccepts(meta, value, place));
  if (accepted) notePassed(value, own);
  return accepted;
}

/** Where in `value` something has yet to pass, or `null` where that is all of it. */
function unpassed(value: unknown, own: Owned): PathSegment[][] | null {
  const written = own.held.get(value);
  if (!written) return null;
  return written.flatMap((step) => {
    const inside = unpassed(entryAt(value as object, step), own);
    return inside ? inside.map((place) => [step, ...place]) : [[step]];
  });
}

function notePassed(value: unknown, own: Owned): void {
  const written = own.held.get(value);
  if (written === undefined) return;
  own.held.set(value, []);
  const container = value as object;
  const inside = written?.map((step) => entryAt(container, step)) ?? Object.values(container);
  for (const inner of inside) notePassed(inner, own);
}

/**
 * Whether a write of `value` to the slot `name` is let in: the app declares `name`, or it is
 * `route`, which every mount carries, and the slot takes `value`. Own keys only, so a
 * name the prototype answers (`toString`, `__proto__`) is no slot. A name that is no slot is
 * reported on the console; a refused value is not, since a bound control refuses that way as the
 * user types, at each value it reads that the refinement does not take, such as 12 for
 * `between(0, 11)`.
 */
export function slotWriteAccepted(
  slots: Record<string, SlotGate>,
  name: string,
  value: unknown,
  at?: readonly PathSegment[],
): boolean {
  if (name !== "route" && !Object.hasOwn(slots, name)) {
    const declared = [...Object.keys(slots), "route"].join(", ");
    console.warn(
      `kumiki: the app declares no slot named "${name}", so the write to it was refused (its slots: ${declared}).`,
    );
    return false;
  }
  return slotAccepts(slots[name], value, at);
}

/** A write a reducer's batch makes that the slot does not take. */
export type RefusedWrite = { readonly slot: string; readonly value: unknown };

/** What a reducer's body hands back that decides whether its batch commits. */
export type ReducerBatch = {
  slots?: Record<string, unknown>;
  /** The writes the body made that were refused as it made them, which a later one may have replaced. */
  rejected?: readonly RefusedWrite[];
};

/** The first refused write of each slot in `batch`: any one keeps the whole batch from committing. */
export function refusedWrites(
  batch: ReducerBatch | null | undefined,
  slotMetas: Record<string, SlotGate>,
): RefusedWrite[] {
  const refused = new Map<string, RefusedWrite>();
  const add = (write: RefusedWrite): void => {
    if (!refused.has(write.slot)) refused.set(write.slot, write);
  };
  for (const write of batch?.rejected ?? []) add(write);
  for (const [slot, value] of Object.entries(batch?.slots ?? {})) {
    if (!slotAccepts(slotMetas[slot], value)) add({ slot, value });
  }
  return [...refused.values()];
}

/** What the `volatile` slots in `live` hold, and what `batch` writes to them or was refused there. */
export function volatileValues(
  live: Record<string, unknown>,
  batch: ReducerBatch | null | undefined,
  slotMetas: Record<string, SlotMeta>,
): VolatileValues {
  const writes = [...(batch?.rejected ?? [])];
  for (const [slot, value] of Object.entries(batch?.slots ?? {})) writes.push({ slot, value });
  return {
    held: Object.keys(slotMetas).flatMap((name) => (slotMetas[name]?.volatile ? [live[name]] : [])),
    written: writes.flatMap(({ slot, value }) => (slotMetas[slot]?.volatile ? [value] : [])),
  };
}

/**
 * What a run of `reducer` on `payload` that panicked is taken to have found in the `volatile` slots
 * and written to them. How far the body came is not known, so where it writes something of
 * `payload` to one, that is all of it but what tells the tile of a `ui` event from another.
 */
export function volatileAtPanic(
  reducer: Pick<ReducerSpec, "takesVolatile">,
  payload: Record<string, unknown>,
  live: Record<string, unknown>,
  slotMetas: Record<string, SlotMeta>,
): VolatileValues {
  const { held } = volatileValues(live, null, slotMetas);
  if (!reducer.takesVolatile) return { held, written: [] };
  const { $el, ...given } = payload as { $el?: Record<string, unknown> };
  if ($el === undefined) return { held, written: [given] };
  const { id: _id, type: _type, ...said } = $el;
  return { held, written: [said] };
}

/** Writes a batch nothing refused into `live`, and says what changed. */
export function commitSlots(
  live: Record<string, unknown>,
  slots: Record<string, unknown>,
  slotMetas: Record<string, SlotMeta>,
): { diffs: SlotDiff[]; dirty: string[] } {
  const diffs: SlotDiff[] = [];
  const dirty: string[] = [];
  for (const [name, after] of Object.entries(slots)) {
    const before = live[name];
    live[name] = after;
    if (slotMetas[name]?.volatile) continue;
    diffs.push({ name, before, after });
    dirty.push(name);
  }
  return { diffs, dirty };
}
