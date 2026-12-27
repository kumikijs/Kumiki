import { type KeyedPairing, ownName, pairKeyedChildren } from "./keyed-pairing.ts";
import type { TileElementMap } from "./tile-ctx.ts";
import { tileTouchedId } from "./tile-equality.ts";
import type { MotionImpl, ReconcileFallback, SeatedTile, TileCtx, TileNode } from "./types.ts";

/** How a renderer seats its children where it does not put each straight under its own element. */
export type ChildSeats = {
  /** The element the children go into. */
  readonly host?: (el: HTMLElement) => Element | null;
  /** From which child on each goes into an element of its own, which `wrap` makes. */
  readonly wrapsFrom?: number;
  readonly wrap?: (child: HTMLElement, parentNode: TileNode) => HTMLElement;
};

const SEATS = new WeakMap<HTMLElement, ChildSeats>();

/** Tells the reconciler where the renderer that made `el` puts the children in it. */
export function seatChildren(el: HTMLElement, seats: ChildSeats): void {
  SEATS.set(el, seats);
}

/** A parent whose children all have a `key` or a `place`, before and after, and its pass. */
export type KeyedParent = {
  readonly parentEl: HTMLElement;
  readonly parentNode: TileNode;
  readonly oldChildren: readonly TileNode[];
  readonly newChildren: readonly TileNode[];
  readonly oldMap: TileElementMap;
  readonly touched: string[];
  readonly ctx: TileCtx;
  readonly motion: MotionImpl | undefined;
  readonly reconcile: (oldNode: TileNode, oldEl: HTMLElement, newNode: TileNode) => HTMLElement;
};

export type KeyedOutcome =
  | { readonly matched: true }
  /** `fallback` is absent where the structural walk that follows is the one to report. */
  | { readonly matched: false; readonly fallback?: ReconcileFallback };

/** Reconciles the children by what tells them apart, or leaves them all as they were. */
export function reconcileKeyed(parent: KeyedParent): KeyedOutcome {
  const { parentEl, oldChildren, newChildren } = parent;
  const seats = SEATS.get(parentEl) ?? {};
  const host = seats.host ? seats.host(parentEl) : parentEl;
  const oldSeats: SeatedTile[] = [];
  let unmapped: TileNode | undefined;
  for (const [index, child] of oldChildren.entries()) {
    const el = parent.oldMap.get(child);
    if (!el) {
      unmapped ??= child;
      continue;
    }
    const seat = host && seatOf(el, host, seats);
    if (!seat) {
      const fallback = { reason: "wrapped-children", index, childKind: child.kind } as const;
      return { matched: false, fallback };
    }
    oldSeats.push({ name: ownName(child), el, seat });
  }
  if (unmapped) {
    const keyed = (child: TileNode) => child.key !== undefined;
    if (!oldChildren.every(keyed) || !newChildren.every(keyed)) return { matched: false };
    throw new Error(
      `reconcile: keyed old tile "${unmapped.key}" has no live element mapping — invariant violation in makeMappingTileCtx`,
    );
  }
  placeChildren(
    parent,
    host as Element,
    seats,
    oldSeats,
    pairKeyedChildren(oldChildren, newChildren),
  );
  return { matched: true };
}

/** What stands in `host` for the child `el`: itself, or the element its renderer wrapped it in. */
function seatOf(el: HTMLElement, host: Element, seats: ChildSeats): HTMLElement | undefined {
  const around = el.parentElement;
  if (around === host) return el;
  return seats.wrap && around?.parentElement === host ? around : undefined;
}

function placeChildren(
  { parentNode, oldChildren, newChildren, ctx, touched, motion, reconcile }: KeyedParent,
  host: Element,
  { wrapsFrom = 0, wrap }: ChildSeats,
  oldSeats: readonly SeatedTile[],
  { oldIndexOf, stays }: KeyedPairing,
): void {
  const seenNew = new Set<string>();
  for (const nc of newChildren) {
    const k = nc.key;
    if (k === undefined) continue;
    if (seenNew.has(k)) {
      throw new Error(
        `reconcile: duplicate TileNode.key "${k}" among sibling tiles — keys must be unique within a parent's children list`,
      );
    }
    seenNew.add(k);
  }
  const tailAnchor = (oldSeats[oldSeats.length - 1] as SeatedTile).seat.nextSibling;
  const kept = new Set(oldIndexOf);
  const leaving = motion?.leave(
    host,
    oldSeats.filter((_, i) => !kept.has(i)),
    oldIndexOf.includes(-1),
  );
  const seats = newChildren.map((newChild, i): SeatedTile => {
    const oldIndex = oldIndexOf[i] as number;
    const old = oldSeats[oldIndex];
    if (!old) touched.push(tileTouchedId(newChild));
    const el = old
      ? reconcile(oldChildren[oldIndex] as TileNode, old.el, newChild)
      : ctx.render(newChild);
    let seat = el;
    if (wrap && i >= wrapsFrom) {
      seat = old && old.seat !== old.el ? old.seat : wrap(el, parentNode);
    }
    return { name: ownName(newChild), el, seat };
  });
  const taken = new Set(seats.map(({ seat }) => seat));
  for (const { seat } of oldSeats) {
    if (!taken.has(seat) && !leaving?.holds(seat) && seat.parentNode === host) seat.remove();
  }
  for (let i = seats.length - 1; i >= 0; i--) {
    const { seat } = seats[i] as SeatedTile;
    if (stays.has(i) && seat.parentNode === host) continue;
    host.insertBefore(seat, seats[i + 1]?.seat ?? tailAnchor);
  }
  leaving?.play(seats.filter((_, i) => oldIndexOf[i] === -1));
}
