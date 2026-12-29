import { pageState } from "./page-state.ts";
import type { TileNode } from "./types.ts";

/** How a renderer seats its children where it does not put each straight under its own element. */
export type ChildSeats = {
  /** The element the children go into. */
  readonly host?: (el: HTMLElement) => Element | null;
  /** From which child on each goes into an element of its own, which `wrap` makes. */
  readonly wrapsFrom?: number;
  readonly wrap?: (child: HTMLElement, parentNode: TileNode) => HTMLElement;
};

/** On what stands in a parent for a tile that is gone and still plays its transition out. */
export const LEAVING = "data-kumiki-leaving";

const SEATS = pageState("seats", () => new WeakMap<HTMLElement, ChildSeats>());

/** Tells the reconciler where the renderer that made `el` puts the children in it. */
export function seatChildren(el: HTMLElement, seats: ChildSeats): void {
  SEATS.set(el, seats);
}

export const seatsIn = (el: HTMLElement): ChildSeats => SEATS.get(el) ?? {};

/** The element the children of the tile `el` stand in, unless its renderer has drawn none. */
export function hostIn(el: HTMLElement): Element | null {
  const { host } = seatsIn(el);
  return host ? host(el) : el;
}

/** What stands in `host` for the child `el`: itself, or the element its renderer wrapped it in. */
export function seatOf(
  el: HTMLElement,
  host: Element,
  { wrap }: ChildSeats,
): HTMLElement | undefined {
  const around = el.parentElement;
  if (around === host) return el;
  return wrap && around?.parentElement === host ? around : undefined;
}
