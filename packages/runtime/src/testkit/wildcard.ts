import { entryKey } from "../core.ts";
import { sameValue } from "./same-value.ts";

// `@@`-prefixed sentinels never collide with a Kumiki field name.
export const WILD = "@@kumiki:wild";

/** A wildcard map key (`<any-id>` in key position): pairs with the one generated entry. */
export const WILD_KEY = "@@kumiki:wild-key";

/** How many `<any-id>` members a Set literal has: each pairs with one generated member. */
export const WILD_MEMBERS = "@@kumiki:wild-members";

/**
 * The `<slots.X>` keys of a Set or Map literal, as `[sentinel, value]` pairs: keyed only once the slots are known.
 */
export const WILD_SLOT_KEYS = "@@kumiki:wild-slot-keys";

function isWildValue(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && Object.hasOwn(v, WILD);
}

/** The value a `<slots.X>` sentinel stands for: slot X after execution. */
function slotWildValue(w: Record<string, unknown>, finalSlots: Record<string, unknown>): unknown {
  return finalSlots[w.slot as string];
}

function keySlotEntries(
  eo: Record<string, unknown>,
  finalSlots: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!Object.hasOwn(eo, WILD_SLOT_KEYS)) return eo;
  const keyed: Record<string, unknown> = {};
  const put = (k: string, v: unknown): void => {
    Object.defineProperty(keyed, k, { value: v, enumerable: true });
  };
  for (const k of Object.keys(eo)) if (k !== WILD_SLOT_KEYS) put(k, eo[k]);
  for (const [w, v] of eo[WILD_SLOT_KEYS] as [Record<string, unknown>, unknown][]) {
    const k = entryKey(slotWildValue(w, finalSlots));
    if (Object.hasOwn(keyed, k)) return undefined;
    put(k, v);
  }
  return keyed;
}

export function wildcardEqual(
  expected: unknown,
  actual: unknown,
  finalSlots: Record<string, unknown>,
): boolean {
  if (isWildValue(expected)) {
    const kind = expected[WILD];
    if (kind === "any-id") return actual !== undefined;
    if (kind === "slot") return sameValue(actual, slotWildValue(expected, finalSlots));
    return false;
  }
  if (
    expected === actual ||
    expected === null ||
    actual === null ||
    typeof expected !== "object" ||
    typeof actual !== "object"
  ) {
    return sameValue(expected, actual);
  }
  const eArr = Array.isArray(expected);
  const aArr = Array.isArray(actual);
  if (eArr || aArr) {
    if (!eArr || !aArr || expected.length !== actual.length) return false;
    return expected.every((x, i) => wildcardEqual(x, (actual as unknown[])[i], finalSlots));
  }
  const eo = keySlotEntries(expected as Record<string, unknown>, finalSlots);
  if (eo === undefined) return false;
  const ao = actual as Record<string, unknown>;
  const literalKeys = Object.keys(eo).filter((k) => k !== WILD_KEY && k !== WILD_MEMBERS);
  for (const k of literalKeys) {
    if (!Object.hasOwn(ao, k) || !wildcardEqual(eo[k], ao[k], finalSlots)) return false;
  }
  const leftover = Object.keys(ao).filter((k) => !literalKeys.includes(k));
  if (Object.hasOwn(eo, WILD_MEMBERS)) {
    return leftover.length === eo[WILD_MEMBERS] && leftover.every((k) => ao[k] === true);
  }
  if (Object.hasOwn(eo, WILD_KEY)) {
    if (leftover.length !== 1) return false;
    return wildcardEqual(eo[WILD_KEY], ao[leftover[0] as string], finalSlots);
  }
  return leftover.length === 0;
}

const ANY_ID_SHOWN = "<any-id>";

/**
 * `pattern` as a failing test shows it: each `<slots.X>` as slot X after execution and each
 * `<any-id>` as `"<any-id>"`, so no sentinel reaches the printed arrow.
 */
export function shownPattern(pattern: unknown, finalSlots: Record<string, unknown>): unknown {
  if (isWildValue(pattern)) {
    return pattern[WILD] === "slot" ? slotWildValue(pattern, finalSlots) : ANY_ID_SHOWN;
  }
  if (Array.isArray(pattern)) return pattern.map((x) => shownPattern(x, finalSlots));
  // A `Bytes` holds no sentinel, and the report writes it as base64 only while it stays one.
  if (pattern === null || typeof pattern !== "object" || pattern instanceof Uint8Array)
    return pattern;
  const po = pattern as Record<string, unknown>;
  const shown: Record<string, unknown> = {};
  const put = (k: string, v: unknown): void => {
    if (!Object.hasOwn(shown, k)) Object.defineProperty(shown, k, { value: v, enumerable: true });
  };
  for (const k of Object.keys(po)) {
    if (k === WILD_KEY || k === WILD_MEMBERS || k === WILD_SLOT_KEYS) continue;
    put(k, shownPattern(po[k], finalSlots));
  }
  if (Object.hasOwn(po, WILD_KEY)) put(ANY_ID_SHOWN, shownPattern(po[WILD_KEY], finalSlots));
  if (Object.hasOwn(po, WILD_SLOT_KEYS)) {
    for (const [w, v] of po[WILD_SLOT_KEYS] as [Record<string, unknown>, unknown][]) {
      put(entryKey(slotWildValue(w, finalSlots)), shownPattern(v, finalSlots));
    }
  }
  const members = Object.hasOwn(po, WILD_MEMBERS) ? (po[WILD_MEMBERS] as number) : 0;
  for (let i = 1; i <= members; i++) {
    put(members === 1 ? ANY_ID_SHOWN : `${ANY_ID_SHOWN} ${i}`, true);
  }
  return shown;
}
