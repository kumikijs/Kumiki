import { allIdentified, isSameTile, ownName } from "./keyed-pairing.ts";
import type { ReconcileDiag } from "./reconcile-diag.ts";
import { getRenderingApp } from "./rendering.ts";
import { hostIn, LEAVING, seatOf, seatsIn } from "./seats.ts";
import { patchCommonProps, patchPropStyle } from "./style.ts";
import type { TileElementMap } from "./tile-ctx.ts";
import { tileFieldsEqual, tileTouchedId } from "./tile-equality.ts";
import type {
  CoreParts,
  MotionImpl,
  ReconcileFallback,
  SeatedTile,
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

/** What one pass over the tree works with, the same at every node it reaches. */
type Pass = {
  readonly oldMap: TileElementMap;
  readonly newMap: TileElementMap;
  readonly ctx: TileCtx;
  readonly patchers: TilePatchers;
  readonly reconcileKeyed: CoreParts["reconcileKeyed"] | undefined;
  readonly motion: MotionImpl | undefined;
  readonly diag: ReconcileDiag | undefined;
  /** The tiles whose elements the pass built or patched. */
  readonly touched: string[];
};

export function reconcileTree(
  args: Omit<Pass, "touched"> & {
    readonly oldNode: TileNode;
    readonly oldEl: HTMLElement;
    readonly newNode: TileNode;
  },
): { el: HTMLElement; touched: string[] } {
  const { oldNode, oldEl, newNode, ...given } = args;
  const pass: Pass = { ...given, touched: [] };
  return { el: reconcileNode(oldNode, oldEl, newNode, pass), touched: pass.touched };
}

function reconcileNode(
  oldNode: TileNode,
  oldEl: HTMLElement,
  newNode: TileNode,
  pass: Pass,
): HTMLElement {
  const { oldMap, newMap, ctx, patchers, motion, touched, diag } = pass;
  if (!isSameTile(oldNode, newNode)) {
    return replaceByAnother(oldNode, oldEl, newNode, pass);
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
      getRenderingApp()?._applyStateStyles?.(
        oldEl,
        (newNode as { props?: TileProps }).props,
        newNode.kind,
      );
      motion?.patchTransition(oldEl, oldNode.props, newNode.props);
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
    return adoptFreshChildren(oldChildren, oldEl, newNode, newChildren, pass);
  }
  if (allIdentified(oldChildren) && allIdentified(newChildren)) {
    if (!pass.reconcileKeyed) {
      throw new Error(
        `a "${newNode.kind}" has keyed children in a build without keyed reconciling`,
      );
    }
    const outcome = pass.reconcileKeyed({
      parentEl: oldEl,
      parentNode: newNode,
      oldChildren,
      newChildren,
      oldMap,
      touched,
      ctx,
      motion,
      reconcile: (from, el, to) => reconcileNode(from, el, to, pass),
    });
    if (outcome.matched) {
      newMap.set(newNode, oldEl);
      return oldEl;
    }
    if (outcome.fallback) diag?.fallback(outcome.fallback, newNode);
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
  for (const pair of resolved.pairs) reconcileNode(pair.oldNode, pair.oldEl, pair.newNode, pass);
  newMap.set(newNode, oldEl);
  return oldEl;
}

function replaceByAnother(
  oldNode: TileNode,
  oldEl: HTMLElement,
  newNode: TileNode,
  { ctx, motion, touched }: Pass,
): HTMLElement {
  const gone = { name: ownName(oldNode), el: oldEl, seat: oldEl };
  const leaving = oldEl.parentElement && motion?.leave(oldEl.parentElement, [gone], true);
  let el: HTMLElement;
  if (leaving?.holds(oldEl)) {
    touched.push(tileTouchedId(newNode));
    el = ctx.render(newNode);
    oldEl.after(el);
  } else {
    el = replaceWithFreshTile(oldEl, newNode, ctx, touched);
  }
  leaving?.play([{ name: ownName(newNode), el, seat: el }], [el]);
  return el;
}

/** Draws `newNode`, of whose children before and after one list is empty, inside `oldEl`. */
function adoptFreshChildren(
  oldChildren: TileNode[],
  oldEl: HTMLElement,
  newNode: TileNode,
  newChildren: TileNode[],
  { ctx, oldMap, newMap, motion, touched }: Pass,
): HTMLElement {
  const fresh = ctx.render(newNode);
  const host = hostIn(oldEl);
  const freshHost = hostIn(fresh);
  if (!motion || !host || !freshHost) {
    oldEl.replaceChildren(...fresh.childNodes);
  } else {
    const gone = seatedIn(oldEl, host, oldChildren, oldMap);
    const entered = seatedIn(fresh, freshHost, newChildren, newMap);
    // What its renderer draws around the children, and may draw instead of them.
    const drawn = [...freshHost.childNodes];
    const around =
      host.childNodes.length - gone.length - host.querySelectorAll(`:scope > [${LEAVING}]`).length;
    const first = entered[0]
      ? drawn.indexOf(entered[0].seat)
      : drawn.length > around
        ? 0
        : drawn.length;
    const taking = drawn.slice(first);
    const leaving = motion.leave(host, gone, taking.length > 0);
    const leavers = [...host.childNodes].filter(leaving.holds);
    if (leavers.length === 0) {
      oldEl.replaceChildren(...fresh.childNodes);
    } else {
      for (const node of [...host.childNodes]) if (!leaving.holds(node)) node.remove();
      host.prepend(...drawn.slice(0, first));
      host.append(...taking);
    }
    leaving.play(entered, taking);
  }
  newMap.set(newNode, oldEl);
  if (newChildren.length === 0) {
    touched.push(tileTouchedId(newNode));
  } else {
    for (const child of newChildren) if (child) touched.push(tileTouchedId(child));
  }
  return oldEl;
}

/** The children of the tile `el` that stand in `host`, as far as its renderer has drawn them. */
function seatedIn(
  el: HTMLElement,
  host: Element,
  children: readonly TileNode[],
  map: TileElementMap,
): SeatedTile[] {
  const seats = seatsIn(el);
  return children.flatMap((child) => {
    const childEl = child && map.get(child);
    const seat = childEl && seatOf(childEl, host, seats);
    return seat ? [{ name: ownName(child), el: childEl, seat }] : [];
  });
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
