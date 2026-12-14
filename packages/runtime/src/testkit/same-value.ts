import { isPlainDataBag } from "../core.ts";

/**
 * Whether a test takes `a` and `b` for the same value: as `==` compares them, except that `NaN`
 * is the same as `NaN`. A test asks whether a slot holds a value, and `==` tells a value holding
 * `NaN` apart from itself, so under it nothing, not even the slot itself, would match such a slot.
 * Replay asks the same of a write, to tell whether it changed the slot.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  const aArr = Array.isArray(a);
  const bArr = Array.isArray(b);
  if (aArr || bArr) {
    if (!aArr || !bArr || a.length !== b.length) return false;
    return a.every((x, i) => sameValue(x, (b as unknown[])[i]));
  }
  const aBytes = a instanceof Uint8Array;
  const bBytes = b instanceof Uint8Array;
  if (aBytes || bBytes) {
    if (!aBytes || !bBytes || a.length !== b.length) return false;
    return a.every((x, i) => x === (b as Uint8Array)[i]);
  }
  if (!isPlainDataBag(a) || !isPlainDataBag(b)) return false;
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao);
  if (ak.length !== Object.keys(bo).length) return false;
  return ak.every((k) => Object.hasOwn(bo, k) && sameValue(ao[k], bo[k]));
}
