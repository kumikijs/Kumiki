import { isPlainDataBag } from "./tile-equality.ts";

/** The language's `==`. */
export function valueEqual(a: unknown, b: unknown): boolean {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  // A List, tuple, record, Map or variant is walked even against itself: one holding `NaN` is
  // `==` to nothing, itself included.
  const aArr = Array.isArray(a);
  const bArr = Array.isArray(b);
  if (aArr || bArr) {
    if (!aArr || !bArr || a.length !== b.length) return false;
    return a.every((x, i) => valueEqual(x, (b as unknown[])[i]));
  }
  const aBytes = a instanceof Uint8Array;
  const bBytes = b instanceof Uint8Array;
  if (aBytes || bBytes) {
    if (!aBytes || !bBytes || a.length !== b.length) return false;
    return a.every((x, i) => x === (b as Uint8Array)[i]);
  }
  if (!isPlainDataBag(a) || !isPlainDataBag(b)) return a === b;
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao);
  if (ak.length !== Object.keys(bo).length) return false;
  // Key presence too: `{a: undefined}` and `{b: undefined}` have equal key
  // counts but are not equal.
  return ak.every((k) => Object.hasOwn(bo, k) && valueEqual(ao[k], bo[k]));
}
