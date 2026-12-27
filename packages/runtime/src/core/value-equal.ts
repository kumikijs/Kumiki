import { isPlainDataBag } from "./tile-equality.ts";

/** The language's `==`. */
export function valueEqual(a: unknown, b: unknown): boolean {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  // A value holding `NaN` is `==` to nothing, itself included, so one compared with itself is
  // `==` exactly when it holds none.
  if (a === b) return !holdsNaN(a);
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

/**
 * Whether `NaN` sits anywhere `==` looks: an element, a field, a payload or a `Map`'s value. A
 * `Map`'s key and a `Set`'s member are stored as text, and `Bytes`, a `File` or a `Date` is not
 * looked into. Values share parts, so each part is visited once, and without recursion, so a value
 * nested deeper than the stack is too.
 */
function holdsNaN(v: object): boolean {
  const seen = new Set<object>();
  const todo: unknown[] = [v];
  while (todo.length > 0) {
    const x = todo.pop();
    if (Number.isNaN(x)) return true;
    if (x === null || typeof x !== "object" || seen.has(x)) continue;
    seen.add(x);
    if (Array.isArray(x)) {
      for (const el of x) todo.push(el);
    } else if (isPlainDataBag(x)) {
      for (const k of Object.keys(x)) todo.push((x as Record<string, unknown>)[k]);
    }
  }
  return false;
}
