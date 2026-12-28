import {
  allIdentified,
  childrenOf,
  type Drawn,
  isInRow,
  isSameTile,
  ownName,
  type TileNode,
} from "./core.ts";

/** The nodes of `drawn` whose elements are among `elements`, from the root down. */
export function nodesOf({ tree, map }: Drawn, elements: ReadonlySet<Element>): TileNode[] {
  const holds = (node: TileNode | null | undefined): boolean => {
    const el = node && map.get(node);
    return el !== undefined && el !== null && elements.has(el);
  };
  const nodes: TileNode[] = [];
  let at = tree && holds(tree) ? tree : undefined;
  while (at) {
    nodes.push(at);
    at = childrenOf(at).find(holds);
  }
  return nodes;
}

/** The node of `tree` that is the same tile as the last of `nodes`, which lead down to it. */
export function sameTileIn(
  tree: TileNode | null,
  nodes: readonly TileNode[],
): TileNode | undefined {
  let at: TileNode | null | undefined = tree;
  let inRow = false;
  for (const [i, node] of nodes.entries()) {
    const parent = nodes[i - 1];
    if (parent && at) at = sameChild(childrenOf(parent), node, childrenOf(at));
    inRow = isInRow(node, inRow);
    if (!at || !isSameTile(node, at, inRow)) return undefined;
  }
  return at ?? undefined;
}

function sameChild(
  siblings: readonly TileNode[],
  child: TileNode,
  now: readonly TileNode[],
): TileNode | undefined {
  if (!allIdentified(siblings) || !allIdentified(now)) return now[siblings.indexOf(child)];
  const name = ownName(child);
  return now.find((node) => ownName(node) === name);
}
