import type { Drawn, TileNode } from "./core.ts";

const NO_CHILDREN: readonly TileNode[] = [];

function childrenOf(node: TileNode): readonly TileNode[] {
  const { children } = node as { children?: readonly TileNode[] };
  return Array.isArray(children) ? children : NO_CHILDREN;
}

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
