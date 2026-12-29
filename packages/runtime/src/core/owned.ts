import type { PathSegment } from "./path.ts";

/**
 * The containers one run of a reducer, or one `fold`, has copied for its writes. Nothing else holds
 * them, so a later write goes into the copy: filling a Map copies it once, not once an entry. What
 * is held is held up to its slot, so nothing inside a container that is not held is.
 */
export type Owned = {
  /**
   * Each container, with the entries written into it since all that is in it passed its slot's
   * refinements, or `null` while it has yet to pass them.
   */
  readonly held: Map<unknown, PathSegment[] | null>;
};

export function owned(): Owned {
  return { held: new Map() };
}

/**
 * `container`, to write its entry `at` into: itself where `own` holds it, and otherwise a copy,
 * held from now on.
 */
export function writable<T extends object>(container: T, at: PathSegment, own?: Owned): T {
  const written = own?.held.get(container);
  if (written !== undefined) {
    written?.push(at);
    return container;
  }
  const copy = (Array.isArray(container) ? [...container] : { ...container }) as T;
  own?.held.set(copy, null);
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
