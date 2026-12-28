import type { PathSegment } from "./path.ts";

/**
 * The containers one run of a reducer, or one `fold`, has copied for its writes. Nothing else holds
 * them, so a later write goes into the copy: filling a Map copies it once, not once an entry. What
 * is held is held up to its slot, so nothing inside a container that is not held is.
 */
export type Owned = {
  /** Each container, and whether all that is in it has passed its slot's refinements. */
  readonly held: Map<unknown, boolean>;
  /** The entry the last update was of. */
  entry?: PathSegment;
};

export function owned(): Owned {
  return { held: new Map() };
}

/** `container`, to write into: itself where `own` holds it, and otherwise a copy, held from now on. */
export function writable<T extends object>(container: T, own?: Owned): T {
  if (own?.held.has(container)) return container;
  const copy = (Array.isArray(container) ? [...container] : { ...container }) as T;
  own?.held.set(copy, false);
  return copy;
}

/** `value` as it is read out of where `own` writes, so that a later write is made to a copy of it. */
export function lent<T>(own: Owned, value: T): T {
  if (own.held.delete(value)) for (const inner of Object.values(value as object)) lent(own, inner);
  return value;
}

/** Assigning a `__proto__` entry would reach the inherited setter, which keeps none. */
export function setEntry<V>(container: Record<string, V>, key: string, value: V): void {
  if (key === "__proto__") {
    Object.defineProperty(container, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } else container[key] = value;
}
