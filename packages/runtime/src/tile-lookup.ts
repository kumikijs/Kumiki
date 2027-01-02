import {
  allIdentified,
  boundTo,
  childrenOf,
  type Drawn,
  idOf,
  isSameChoice,
  isSameControl,
  pairKeyedChildren,
  type Row,
  rowOf,
  type TileNode,
} from "./core.ts";

/** The elements around `el` and itself, outermost first, from under `view` down where it is given. */
export function elementsAround(el: Element, view?: Element): Element[] {
  const around: Element[] = [];
  for (let at: Element | null = el; at && at !== view; at = at.parentElement) around.unshift(at);
  return around;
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

/**
 * The tile in `tree` that is the last of `nodes`, which lead down to it from the root of the tree
 * before: the one that stands where it did, or else one of its name, the nearest first. What holds
 * it may be a tile of another kind by now. Only a node that `isNew` takes counts.
 */
export function sameTileIn(
  tree: TileNode | null,
  nodes: readonly TileNode[],
  isNew: (node: TileNode) => boolean,
): TileNode | undefined {
  const tile = nodes.at(-1);
  if (!tile) return undefined;
  /** What stands where each of the nodes did, as far down as something does. */
  const places: TileNode[] = [];
  let row: Row;
  for (const [i, node] of nodes.entries()) {
    const parent = nodes[i - 1];
    const above = places[i - 1];
    const place =
      parent && above ? childInPlaceOf(node, parent, above) : i === 0 ? tree : undefined;
    if (!place) break;
    row = rowOf(place, row);
    places.push(place);
  }
  const place = places[nodes.length - 1];
  if (place?.kind === tile.kind && isSameControl(tile, place, row) && isNew(place)) {
    return place;
  }
  for (let i = places.length - 1; i >= 0; i--) {
    const found = namesakeIn(places[i] as TileNode, nodes[i] as TileNode, tile);
    if (found && isNew(found)) return found;
  }
  return undefined;
}

function childInPlaceOf(child: TileNode, parent: TileNode, place: TileNode): TileNode | undefined {
  const siblings = childrenOf(parent);
  const now = childrenOf(place);
  const index = siblings.indexOf(child);
  if (!allIdentified(siblings) || !allIdentified(now)) {
    return siblings.length === now.length ? now[index] : undefined;
  }
  const ofOneKind = (nodes: readonly TileNode[]): TileNode[] =>
    nodes.map((node) => ({ ...node, kind: "box", children: [], props: {} }) as TileNode);
  return now[pairKeyedChildren(ofOneKind(siblings), ofOneKind(now)).oldIndexOf.indexOf(index)];
}

/** A node in a tree, and the row of that tree it is in, with the names of the rows around it. */
type PlacedTile = {
  readonly node: TileNode;
  readonly row: Row;
  readonly keys: string;
};

function placedTiles(tree: TileNode): PlacedTile[] {
  const tiles: PlacedTile[] = [];
  const add = (node: TileNode, row: Row, keys: string): void => {
    tiles.push({ node, row, keys });
    for (const child of childrenOf(node)) {
      if (!child) continue;
      const { key } = child;
      const isNamed = key !== undefined && !child.row;
      add(child, rowOf(child, row), isNamed ? JSON.stringify([keys, key]) : keys);
    }
  };
  add(tree, undefined, "");
  return tiles;
}

export const tilesOf = (tree: TileNode | null): TileNode[] =>
  tree ? placedTiles(tree).map(({ node }) => node) : [];

/** What tells that a tile goes by the name of `old`, the surest name first. */
const NAMED: readonly ((old: PlacedTile, tile: PlacedTile) => boolean)[] = [
  ({ node: old }, { node }) => idOf(old) !== undefined && idOf(old) === idOf(node),
  ({ node: old }, { node }) =>
    boundTo(old) !== undefined && boundTo(old) === boundTo(node) && isSameChoice(old, node),
  isWrittenAs,
];

function isWrittenAs(old: PlacedTile, { node, row, keys }: PlacedTile): boolean {
  if (old.node.written === undefined || old.node.written !== node.written) return false;
  if (old.keys !== keys || old.row === "unnamed" || row === "unnamed") return false;
  return isSameChoice(old.node, node);
}

/**
 * The node in `tree` that has the `id` of `tile`, which `was` holds, or else its bind, or is written
 * as it is. Of several alike, it is the one that comes as far down among them.
 */
function namesakeIn(tree: TileNode, was: TileNode, tile: TileNode): TileNode | undefined {
  const now = placedTiles(tree);
  const before = placedTiles(was);
  const old = before.find(({ node }) => node === tile);
  if (!old) return undefined;
  for (const isNamed of NAMED) {
    const were = before.filter((other) => isNamed(old, other));
    const are = now.filter((other) => isNamed(old, other));
    if (are.length === 0 || are.length !== were.length) continue;
    const { node, keys } = are[were.indexOf(old)] as PlacedTile;
    // Another row may go by what this one did, now that it stands where this one stood.
    const isOfAnother = keys !== "" && keys !== old.keys && before.some((c) => c.keys === keys);
    return isOfAnother ? undefined : node;
  }
  return undefined;
}

/** The one node in `tree` that has this `id`, or else this bind. */
export function tileNamed(
  tree: TileNode | null,
  id: string | undefined,
  bind: string | undefined,
): TileNode | undefined {
  const tiles = tilesOf(tree);
  const byId = tiles.filter((node) => id !== undefined && idOf(node) === id);
  const byBind = tiles.filter((node) => bind !== undefined && boundTo(node) === bind);
  return [byId, byBind].find(({ length }) => length === 1)?.[0];
}
