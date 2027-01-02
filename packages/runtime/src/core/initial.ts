import { isPanic, KumikiPanic, panicInfo } from "./panic.ts";
import { type EmitSpec, type InitEntry, seedSlotDefaults } from "./types.ts";

/**
 * A slot table entry's start: its initial value, or what computing that value threw. `compute` is
 * for a test, which gives the environment the value is read from after the app was built.
 */
type Initial = { value: unknown; thrown?: unknown; compute?: () => unknown };

// The compiled module computes a slot's initial value and an `app.init` entry's arguments as it
// builds the app object, where nothing can report a throw yet. What throws there is kept in the
// value's place for what starts the app to report.

/** Where what computing the slot `slot`'s initial value threw is reported. */
export const slotLocation = (slot: string): string => `slot "${slot}"`;

/** The slot `slot`'s entry in the slot table, from the initial value `compute` computes. */
export function slotInitial(slot: string, compute: () => unknown): Initial {
  try {
    return { value: compute(), compute };
  } catch (e) {
    if (isPanic(e) && e.location === undefined) e.location = slotLocation(slot);
    return { value: undefined, thrown: e, compute };
  }
}

/**
 * What computing the slot `slot`'s initial value threw, as a panic that names where: a throw that
 * is not a panic carries no location, so it is the cause of a panic located at the slot.
 */
function locatedPanic(slot: string, thrown: unknown): unknown {
  if (isPanic(thrown)) return thrown;
  return new KumikiPanic(panicInfo(thrown).message, slotLocation(slot), { cause: thrown });
}

/** The `app.init` entry that emits `effect` with the arguments `args` computes. */
export function initEmit(effect: string, compute: () => unknown[]): InitEntry {
  try {
    return { effect, args: compute(), compute };
  } catch (e) {
    return { effect, thrown: e, compute };
  }
}

/**
 * Sets each slot in `live` to its initial value, as `seedSlotDefaults` does. A slot whose initial
 * value threw throws that again here, as a panic located at the slot, before any slot is set.
 */
export function seedInitialValues(
  live: Record<string, unknown>,
  slots: Readonly<Record<string, Initial>>,
): void {
  for (const [name, meta] of Object.entries(slots)) {
    if ("thrown" in meta) throw locatedPanic(name, meta.thrown);
  }
  seedSlotDefaults(live, slots);
}

/** The emit `entry` makes. An entry whose arguments threw throws that again here. */
export function initEmitOf(entry: InitEntry): EmitSpec {
  if ("thrown" in entry) throw entry.thrown;
  return entry;
}
