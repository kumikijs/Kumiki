import { allIdentified, type KeyedPairing, pairKeyedChildren } from "./keyed-pairing.ts";
import type { ReconcileDiag } from "./reconcile-diag.ts";
import { patchCommonProps, patchPropStyle } from "./style.ts";
import type { TileElementMap } from "./tile-ctx.ts";
import { tileFieldsEqual, tileTouchedId } from "./tile-equality.ts";
import type {
  ReconcileFallback,
  TileCtx,
  TileNode,
  TilePatcher,
  TilePatchers,
  TileProps,
} from "./types.ts";
import { refreshUiHandlerSlot } from "./ui-events.ts";

export class PatchRequiresRebuild extends Error {
  readonly isPatchRequiresRebuild = true as const;
  constructor(reason: string) {
    super(`patcher declined in-place update: ${reason}`);
    this.name = "PatchRequiresRebuild";
  }
}

export function reconcileTree(args: {
  oldNode: TileNode;
  oldEl: HTMLElement;
  oldMap: TileElementMap;
  newNode: TileNode;
  newMap: TileElementMap;
  ctx: TileCtx;
  patchers: TilePatchers;
  diag?: ReconcileDiag | undefined;
}): { el: HTMLElement; touched: string[] } {
  const touched: string[] = [];
  const el = reconcileNode(
    args.oldNode,
    args.oldEl,
    args.oldMap,
    args.newNode,
    args.newMap,
    args.ctx,
    args.patchers,
    touched,
    args.diag,
  );
  return { el, touched };
}

function reconcileNode(
  oldNode: TileNode,
  oldEl: HTMLElement,
  oldMap: TileElementMap,
  newNode: TileNode,
  newMap: TileElementMap,
  ctx: TileCtx,
  patchers: TilePatchers,
  touched: string[],
  diag?: ReconcileDiag | undefined,
): HTMLElement {
  if (oldNode.kind !== newNode.kind) {
    return replaceWithFreshTile(oldEl, newNode, ctx, touched);
  }
  if (!tileFieldsEqual(oldNode, newNode)) {
    diag?.neverEqual(oldNode, newNode);
    const patcher = (patchers as Record<string, TilePatcher | undefined>)[newNode.kind];
    if (patcher) {
      try {
        patcher(oldEl, oldNode as never, newNode as never, ctx);
      } catch (e) {
        if (e instanceof PatchRequiresRebuild) {
          return replaceWithFreshTile(oldEl, newNode, ctx, touched);
        }
        throw e;
      }
      refreshUiHandlerSlot(oldEl, (newNode as { props?: TileProps }).props);
      patchCommonProps(
        oldEl,
        (oldNode as { props?: TileProps }).props,
        (newNode as { props?: TileProps }).props,
      );
      patchPropStyle(
        oldEl,
        (oldNode as { props?: TileProps }).props,
        (newNode as { props?: TileProps }).props,
        newNode.kind,
      );
      touched.push(tileTouchedId(newNode));
    } else {
      diag?.fallback({ reason: "no-patcher" }, newNode);
      return replaceWithFreshTile(oldEl, newNode, ctx, touched);
    }
  } else if (newNode.kind === "error") {
    try {
      patchers.error?.(oldEl, oldNode as never, newNode as never, ctx);
    } catch (e) {
      if (e instanceof PatchRequiresRebuild) {
        return replaceWithFreshTile(oldEl, newNode, ctx, touched);
      }
      throw e;
    }
  }
  const oldChildren = getTileChildren(oldNode);
  const newChildren = getTileChildren(newNode);
  if (oldChildren.length === 0 && newChildren.length === 0) {
    newMap.set(newNode, oldEl);
    return oldEl;
  }
  if (oldChildren.length === 0 || newChildren.length === 0) {
    return adoptFreshChildren(oldEl, newNode, newChildren, ctx, newMap, touched);
  }
  if (allIdentified(oldChildren) && allIdentified(newChildren)) {
    const decision = decideKeyedPass(oldEl, newNode, oldChildren, newChildren, oldMap);
    if (!decision.run) {
      if (decision.fallback) diag?.fallback(decision.fallback, newNode);
    } else {
      reconcileKeyedChildren(
        oldEl,
        oldChildren,
        decision.oldEls,
        newChildren,
        decision.pairing,
        oldMap,
        newMap,
        ctx,
        patchers,
        touched,
        diag,
      );
      newMap.set(newNode, oldEl);
      return oldEl;
    }
  }
  if (oldChildren.length !== newChildren.length) {
    diag?.fallback(
      {
        reason: "child-count-change",
        oldCount: oldChildren.length,
        newCount: newChildren.length,
      },
      newNode,
    );
    return replaceWithFreshTile(oldEl, newNode, ctx, touched);
  }
  const resolved = resolvePositionalChildren(oldChildren, newChildren, oldMap);
  if (!resolved.paired) {
    diag?.fallback(resolved.fallback, newNode);
    return replaceWithFreshTile(oldEl, newNode, ctx, touched);
  }
  for (const pair of resolved.pairs) {
    reconcileNode(
      pair.oldNode,
      pair.oldEl,
      oldMap,
      pair.newNode,
      newMap,
      ctx,
      patchers,
      touched,
      diag,
    );
  }
  newMap.set(newNode, oldEl);
  return oldEl;
}

function adoptFreshChildren(
  oldEl: HTMLElement,
  newNode: TileNode,
  newChildren: TileNode[],
  ctx: TileCtx,
  newMap: TileElementMap,
  touched: string[],
): HTMLElement {
  const fresh = ctx.render(newNode);
  oldEl.replaceChildren(...Array.from(fresh.childNodes));
  newMap.set(newNode, oldEl);
  if (newChildren.length === 0) {
    touched.push(tileTouchedId(newNode));
  } else {
    for (const child of newChildren) if (child) touched.push(tileTouchedId(child));
  }
  return oldEl;
}

export const WRAPPING_TILE_KINDS: readonly string[] = Object.freeze([
  "overlay",
  "modal",
  "drawer",
  "popover",
]);

const WRAPPING_TILE_KIND_SET: ReadonlySet<string> = new Set(WRAPPING_TILE_KINDS);

type KeyedPassDecision =
  | { readonly run: true; readonly oldEls: readonly HTMLElement[]; readonly pairing: KeyedPairing }
  /** `fallback` is absent where the structural walk that follows is the one to report. */
  | { readonly run: false; readonly fallback?: ReconcileFallback };

function decideKeyedPass(
  parentEl: HTMLElement,
  parentNode: TileNode,
  oldChildren: TileNode[],
  newChildren: TileNode[],
  oldMap: TileElementMap,
): KeyedPassDecision {
  const wrapped = firstWrappedChild(parentEl, oldChildren, oldMap);
  if (wrapped) {
    return {
      run: false,
      fallback: { reason: "wrapped-children", index: wrapped.index, childKind: wrapped.childKind },
    };
  }
  const oldEls: HTMLElement[] = [];
  for (const oldChild of oldChildren) {
    const el = oldMap.get(oldChild);
    if (!el) {
      const keyed = (child: TileNode) => child.key !== undefined;
      if (!oldChildren.every(keyed) || !newChildren.every(keyed)) return { run: false };
      throw new Error(
        `reconcile: keyed old tile "${oldChild.key}" has no live element mapping — invariant violation in makeMappingTileCtx`,
      );
    }
    oldEls.push(el);
  }
  const pairing = pairKeyedChildren(oldChildren, newChildren);
  const newcomer = WRAPPING_TILE_KIND_SET.has(parentNode.kind)
    ? pairing.oldIndexOf.indexOf(-1)
    : -1;
  if (newcomer < 0) return { run: true, oldEls, pairing };
  return {
    run: false,
    fallback: {
      reason: "unplaceable-insert",
      index: newcomer,
      childKind: (newChildren[newcomer] as TileNode).kind,
    },
  };
}

/** One positional child pair, with the live element the old side is mounted as. */
type PositionalChildPair = {
  readonly oldNode: TileNode;
  readonly oldEl: HTMLElement;
  readonly newNode: TileNode;
};

type PositionalChildFallback = Extract<
  ReconcileFallback,
  { reason: "child-hole" | "child-unmapped" }
>;

/** Either the whole child list paired up, or the reason none of it did. */
type PositionalChildResult =
  | { readonly paired: true; readonly pairs: readonly PositionalChildPair[] }
  | { readonly paired: false; readonly fallback: PositionalChildFallback };

function resolvePositionalChildren(
  oldChildren: TileNode[],
  newChildren: TileNode[],
  oldMap: TileElementMap,
): PositionalChildResult {
  const pairs: PositionalChildPair[] = [];
  for (let i = 0; i < newChildren.length; i++) {
    const oldNode = oldChildren[i];
    const newNode = newChildren[i];
    if (!oldNode || !newNode) {
      return { paired: false, fallback: { reason: "child-hole", index: i } };
    }
    const oldEl = oldMap.get(oldNode);
    if (!oldEl) {
      return {
        paired: false,
        fallback: { reason: "child-unmapped", index: i, childKind: oldNode.kind },
      };
    }
    pairs.push({ oldNode, oldEl, newNode });
  }
  return { paired: true, pairs };
}

function firstWrappedChild(
  parentEl: HTMLElement,
  oldChildren: TileNode[],
  oldMap: TileElementMap,
): { index: number; childKind: string } | undefined {
  for (let i = 0; i < oldChildren.length; i++) {
    const child = oldChildren[i];
    if (!child) continue;
    const el = oldMap.get(child);
    if (el && el.parentNode !== parentEl) return { index: i, childKind: child.kind };
  }
  return undefined;
}

function reconcileKeyedChildren(
  parentEl: HTMLElement,
  oldChildren: TileNode[],
  oldEls: readonly HTMLElement[],
  newChildren: TileNode[],
  pairing: KeyedPairing,
  oldMap: TileElementMap,
  newMap: TileElementMap,
  ctx: TileCtx,
  patchers: TilePatchers,
  touched: string[],
  diag?: ReconcileDiag | undefined,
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
  const { oldIndexOf, stays } = pairing;
  const targetEls = newChildren.map((newChild, i) => {
    const oldIndex = oldIndexOf[i] as number;
    if (oldIndex < 0) {
      touched.push(tileTouchedId(newChild));
      return ctx.render(newChild);
    }
    return reconcileNode(
      oldChildren[oldIndex] as TileNode,
      oldEls[oldIndex] as HTMLElement,
      oldMap,
      newChild,
      newMap,
      ctx,
      patchers,
      touched,
      diag,
    );
  });
  const kept = new Set(oldIndexOf);
  for (let i = 0; i < oldChildren.length; i++) {
    if (!kept.has(i)) parentEl.removeChild(oldEls[i] as HTMLElement);
  }
  for (let i = targetEls.length - 1; i >= 0; i--) {
    if (stays.has(i)) continue;
    parentEl.insertBefore(targetEls[i] as HTMLElement, targetEls[i + 1] ?? tailAnchor);
  }
}

function childListEnd(oldEls: readonly HTMLElement[]): ChildNode | null {
  return (oldEls[oldEls.length - 1] as HTMLElement).nextSibling;
}

function replaceWithFreshTile(
  oldEl: HTMLElement,
  newNode: TileNode,
  ctx: TileCtx,
  touched: string[],
): HTMLElement {
  touched.push(tileTouchedId(newNode));
  const fresh = ctx.render(newNode);
  const parent = oldEl.parentNode;
  if (!parent) {
    throw new Error(
      `reconcile: cannot splice new tile "${newNode.kind}" — old element has no parent (subtree detached from live DOM)`,
    );
  }
  parent.replaceChild(fresh, oldEl);
  return fresh;
}

const EMPTY_TILES: TileNode[] = [];

function getTileChildren(node: TileNode): TileNode[] {
  const c = (node as { children?: TileNode[] }).children;
  return Array.isArray(c) ? c : EMPTY_TILES;
}
