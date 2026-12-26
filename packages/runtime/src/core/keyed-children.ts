import { type KeyedPairing, pairKeyedChildren } from "./keyed-pairing.ts";
import type { TileElementMap } from "./tile-ctx.ts";
import { tileTouchedId } from "./tile-equality.ts";
import type { ReconcileFallback, TileCtx, TileNode } from "./types.ts";

/** A parent whose children all have a `key` or a `place`, before and after, and its pass. */
export type KeyedParent = {
  readonly parentEl: HTMLElement;
  readonly parentNode: TileNode;
  readonly oldChildren: readonly TileNode[];
  readonly newChildren: readonly TileNode[];
  readonly oldMap: TileElementMap;
  readonly touched: string[];
  readonly ctx: TileCtx;
  readonly reconcile: (oldNode: TileNode, oldEl: HTMLElement, newNode: TileNode) => HTMLElement;
};

export type KeyedOutcome =
  | { readonly matched: true }
  /** `fallback` is absent where the structural walk that follows is the one to report. */
  | { readonly matched: false; readonly fallback?: ReconcileFallback };

/** Reconciles the children by what tells them apart, or leaves them all as they were. */
export function reconcileKeyed(parent: KeyedParent): KeyedOutcome {
  const { oldChildren, newChildren } = parent;
  const wrapped = firstWrappedChild(parent);
  if (wrapped) return { matched: false, fallback: { reason: "wrapped-children", ...wrapped } };
  const oldEls: HTMLElement[] = [];
  for (const oldChild of oldChildren) {
    const el = parent.oldMap.get(oldChild);
    if (!el) {
      const keyed = (child: TileNode) => child.key !== undefined;
      if (!oldChildren.every(keyed) || !newChildren.every(keyed)) return { matched: false };
      throw new Error(
        `reconcile: keyed old tile "${oldChild.key}" has no live element mapping — invariant violation in makeMappingTileCtx`,
      );
    }
    oldEls.push(el);
  }
  const pairing = pairKeyedChildren(oldChildren, newChildren);
  const newcomer = WRAPPING_TILE_KIND_SET.has(parent.parentNode.kind)
    ? pairing.oldIndexOf.indexOf(-1)
    : -1;
  if (newcomer >= 0) {
    const { kind } = newChildren[newcomer] as TileNode;
    return {
      matched: false,
      fallback: { reason: "unplaceable-insert", index: newcomer, childKind: kind },
    };
  }
  placeChildren(parent, oldEls, pairing);
  return { matched: true };
}

export const WRAPPING_TILE_KINDS: readonly string[] = Object.freeze([
  "overlay",
  "modal",
  "drawer",
  "popover",
]);

const WRAPPING_TILE_KIND_SET: ReadonlySet<string> = new Set(WRAPPING_TILE_KINDS);

function firstWrappedChild({
  parentEl,
  oldChildren,
  oldMap,
}: KeyedParent): { index: number; childKind: string } | undefined {
  for (const [index, child] of oldChildren.entries()) {
    const el = oldMap.get(child);
    if (el && el.parentNode !== parentEl) return { index, childKind: child.kind };
  }
  return undefined;
}

function placeChildren(
  { parentEl, oldChildren, newChildren, ctx, touched, reconcile }: KeyedParent,
  oldEls: readonly HTMLElement[],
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
  const tailAnchor = childListEnd(oldEls);
  const targetEls = newChildren.map((newChild, i) => {
    const oldIndex = oldIndexOf[i] as number;
    if (oldIndex < 0) {
      touched.push(tileTouchedId(newChild));
      return ctx.render(newChild);
    }
    return reconcile(oldChildren[oldIndex] as TileNode, oldEls[oldIndex] as HTMLElement, newChild);
  });
  const kept = new Set(oldIndexOf);
  for (const [i, el] of oldEls.entries()) if (!kept.has(i)) parentEl.removeChild(el);
  for (let i = targetEls.length - 1; i >= 0; i--) {
    if (stays.has(i)) continue;
    parentEl.insertBefore(targetEls[i] as HTMLElement, targetEls[i + 1] ?? tailAnchor);
  }
}

function childListEnd(oldEls: readonly HTMLElement[]): ChildNode | null {
  return (oldEls[oldEls.length - 1] as HTMLElement).nextSibling;
}
