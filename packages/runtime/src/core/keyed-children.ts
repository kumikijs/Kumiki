import { type KeyedPairing, ownName, pairKeyedChildren } from "./keyed-pairing.ts";
import { type ChildSeats, hostIn, seatOf, seatsIn } from "./seats.ts";
import type { TileElementMap } from "./tile-ctx.ts";
import { tileTouchedId } from "./tile-equality.ts";
import type { MotionImpl, ReconcileFallback, SeatedTile, TileCtx, TileNode } from "./types.ts";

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
  const seats = seatsIn(parentEl);
  const host = hostIn(parentEl);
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
  const wraps = (i: number): boolean => wrap !== undefined && i >= wrapsFrom;
  // One that moves into a wrapper or out of one takes a place as a newcomer does.
  const takesPlace = oldIndexOf.map((oldIndex, i) => {
    const old = oldSeats[oldIndex];
    return !old || (old.seat !== old.el) !== wraps(i);
  });
  const leaving = motion?.leave(
    host,
    oldSeats.filter((_, i) => !kept.has(i)),
    takesPlace.includes(true),
  );
  const seats = newChildren.map((newChild, i): SeatedTile => {
    const oldIndex = oldIndexOf[i] as number;
    const old = oldSeats[oldIndex];
    if (!old) touched.push(tileTouchedId(newChild));
    const el = old
      ? reconcile(oldChildren[oldIndex] as TileNode, old.el, newChild)
      : ctx.render(newChild);
    let seat = el;
    if (wrap && wraps(i)) seat = takesPlace[i] || !old ? wrap(el, parentNode) : old.seat;
    return { name: ownName(newChild), el, seat };
  });
  const taken = new Set(seats.map(({ seat }) => seat));
  for (const { seat } of oldSeats) {
    if (!taken.has(seat) && !leaving?.holds(seat) && seat.parentNode === host) seat.remove();
  }
  for (let i = seats.length - 1; i >= 0; i--) {
    const { seat } = seats[i] as SeatedTile;
    if (stays.has(i) && seat.parentNode === host) continue;
    if (oldIndexOf[i] !== -1) motion?.settle(seat);
    host.insertBefore(seat, seats[i + 1]?.seat ?? tailAnchor);
  }
  leaving?.play(
    seats.filter((_, i) => oldIndexOf[i] === -1),
    seats.flatMap(({ seat }, i) => (takesPlace[i] ? [seat] : [])),
  );
}
