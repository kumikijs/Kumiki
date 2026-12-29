import { pageState } from "./page-state.ts";
import type { TileProps } from "./types.ts";

/** The elements of the tiles whose text goes to a `volatile` slot, or comes from one. */
const VOLATILE_TILES = pageState("volatileTiles", () => new WeakSet<Element>());

/** The payloads of the events on what is typed into one. */
const TYPED_VOLATILE = pageState("typedVolatile", () => new WeakSet<object>());

export function noteVolatileTile(el: Element, props?: TileProps): void {
  if (props?._volatile === true) VOLATILE_TILES.add(el);
  else VOLATILE_TILES.delete(el);
}

/**
 * `payload`, what the reducers `heard` runs are given of an event on `at`, an element in it. Noted
 * where `at` is a password field or belongs to a volatile tile, since the payload itself does not
 * say so: a key typed there reaches a container's reducers with what the container is written with.
 */
export function eventPayload<P extends object>(payload: P, heard: Element, at: Element = heard): P {
  for (let el: Element | null = at; el !== null; el = el === heard ? null : el.parentElement) {
    if (VOLATILE_TILES.has(el) || (el as HTMLInputElement).type === "password") {
      TYPED_VOLATILE.add(payload);
      break;
    }
  }
  return payload;
}

export function typedVolatile(payload: object): boolean {
  return TYPED_VOLATILE.has(payload);
}
