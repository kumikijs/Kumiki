import { allIdentified, ownName } from "./keyed-pairing.ts";
import type { ReconcileDiag } from "./reconcile-diag.ts";
import { getRenderingApp } from "./rendering.ts";
import { childrenOf, isSameTile, type Row, rowOf } from "./same-tile.ts";
import { replaceDrawn } from "./seats.ts";
import { dropCommonProps, ensureTileStyle, patchCommonProps } from "./style.ts";
import type { TileElementMap } from "./tile-ctx.ts";
import { tileFieldsEqual, tileTouchedId } from "./tile-equality.ts";
import type {
  CoreParts,
  MotionImpl,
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

/** Whether a patcher threw `e` to decline: the patcher of a host can be from another copy of this. */
const asksForRebuild = (e: unknown): boolean =>
  (e as Partial<PatchRequiresRebuild> | null)?.isPatchRequiresRebuild === true;

/** What one pass over the tree works with, the same at every node it reaches. */
type Pass = {
  readonly oldMap: TileElementMap;
  readonly newMap: TileElementMap;
  readonly ctx: TileCtx;
  readonly patchers: TilePatchers;
  readonly reconcileKeyed: CoreParts["reconcileKeyed"] | undefined;
  readonly motion: MotionImpl | undefined;
  readonly diag: ReconcileDiag | undefined;
  /** The tiles whose element no longer shows what they were last drawn with. */
  readonly behind: ReadonlySet<Element>;
  /** Whether every tile is drawn with another theme than before, which no field of it tells. */
  readonly rethemed: boolean;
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
  return { el: reconcileNode(oldNode, oldEl, newNode, pass, undefined), touched: pass.touched };
}

/** `node` as a control shows it that a user has since changed: a patcher leaves alone what is as drawn. */
const withoutValue = (node: TileNode) => ({ ...node, value: undefined, text: undefined });

function styleByProps(el: HTMLElement, { kind, props }: TileNode & { props?: TileProps }): void {
  ensureTileStyle(el, props, kind);
  getRenderingApp()?._applyStateStyles?.(el, props, kind);
}

function reconcileNode(
  oldNode: TileNode,
  oldEl: HTMLElement,
  newNode: TileNode,
  pass: Pass,
  around: Row,
): HTMLElement {
  const { oldMap, newMap, ctx, patchers, motion, touched, diag } = pass;
  const row = rowOf(newNode, around);
  if (!isSameTile(oldNode, newNode, row)) {
    return replaceByAnother(oldNode, oldEl, newNode, pass);
  }
  const changed = !tileFieldsEqual(oldNode, newNode);
  if (changed) diag?.neverEqual(oldNode, newNode);
  const behind = pass.behind.has(oldEl);
  const patcher = (patchers as Record<string, TilePatcher | undefined>)[newNode.kind];
  // The element of a host's own renderer that is no patcher's stays where only the theme is another.
  if (changed || behind || (pass.rethemed && patcher)) {
    if (patcher) {
      const { props: before } = oldNode as { props?: TileProps };
      const { props: after } = newNode as { props?: TileProps };
      dropCommonProps(oldEl, before, after);
      try {
        patcher(oldEl, (behind ? withoutValue(oldNode) : oldNode) as never, newNode as never, ctx);
      } catch (e) {
        if (asksForRebuild(e)) {
          return replaceWithFreshTile(oldEl, newNode, ctx, touched);
        }
        throw e;
      }
      refreshUiHandlerSlot(oldEl, after);
      patchCommonProps(oldEl, before, after);
      styleByProps(oldEl, newNode);
      motion?.patchTransition(oldEl, oldNode.props, newNode.props);
      touched.push(tileTouchedId(newNode));
    } else {
      diag?.fallback({ reason: "no-patcher" }, newNode);
      return replaceWithFreshTile(oldEl, newNode, ctx, touched);
    }
  } else if (pass.rethemed) {
    styleByProps(oldEl, newNode);
  } else if (newNode.kind === "error") {
    try {
      patchers.error?.(oldEl, oldNode as never, newNode as never, ctx);
    } catch (e) {
      if (asksForRebuild(e)) {
        return replaceWithFreshTile(oldEl, newNode, ctx, touched);
      }
      throw e;
    }
  }
  const oldChildren = childrenOf(oldNode);
  const newChildren = childrenOf(newNode);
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
      reconcile: (from, el, to) => reconcileNode(from, el, to, pass, row),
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
  for (const pair of resolved.pairs) {
    reconcileNode(pair.oldNode, pair.oldEl, pair.newNode, pass, row);
  }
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
  oldChildren: readonly TileNode[],
  oldEl: HTMLElement,
  newNode: TileNode,
  newChildren: readonly TileNode[],
  { ctx, oldMap, newMap, motion, touched }: Pass,
): HTMLElement {
  const fresh = ctx.render(newNode);
  if (motion) {
    motion.swapChildren(
      { el: oldEl, children: oldChildren, map: oldMap },
      { el: fresh, children: newChildren, map: newMap },
    );
  } else {
    replaceDrawn(oldEl, fresh.childNodes);
  }
  newMap.set(newNode, oldEl);
  if (newChildren.length === 0) {
    touched.push(tileTouchedId(newNode));
  } else {
    for (const child of newChildren) if (child) touched.push(tileTouchedId(child));
  }
  return oldEl;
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
  oldChildren: readonly TileNode[],
  newChildren: readonly TileNode[],
  oldMap: TileElementMap,
): PositionalChildResult {
  const pairs: PositionalChildPair[] = [];
  for (let i = 0; i < newChildren.length; i++) {
    const oldNode = oldChildren[i];
    const newNode = newChildren[i];
    if (!oldNode && !newNode) continue;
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
