import type { TileNode } from "./types.ts";

export type KeyedPairing = {
  /** For each new child, the index of the old child whose element it takes, or -1 for a newcomer. */
  readonly oldIndexOf: readonly number[];
  /** The indices of the new children whose elements stay where they are. */
  readonly stays: ReadonlySet<number>;
};

/** Whether there are nodes, and each has a key or a place to tell it from the others by. */
export function allIdentified(nodes: readonly (TileNode | null | undefined)[]): boolean {
  return (
    nodes.length > 0 &&
    nodes.every((n) => typeof n?.key === "string" || typeof n?.place === "string")
  );
}

/**
 * Pairs new children with old ones of the same `key`, or of the same `place` where they have none.
 * A node a loop marks `alike` pairs with any old one alike, and a row edited where it stands with
 * the row it was. Chosen so that the most elements stay where they are and, among those choices, so
 * that the most go to the child that has their `key`.
 */
export function pairKeyedChildren(
  oldChildren: readonly TileNode[],
  newChildren: readonly TileNode[],
): KeyedPairing {
  const inPlace = rowsInPlace(oldChildren, newChildren);
  const oldNames = oldChildren.map(ownName);
  const newNames = newChildren.map(ownName);
  for (const [i, old] of inPlace) {
    const { row } = newChildren[i] as TileNode;
    newNames[i] = `row ${row?.at} ${whatIs(newChildren[i] as TileNode)}`;
    oldNames[old] = `row ${row?.at} ${whatIs(oldChildren[old] as TileNode)}`;
  }
  const oldOf = new Map(oldNames.map((name, i) => [name, i]));
  /** For each new child, the old one that is the same as far as its name tells, or -1. */
  const own = newNames.map((name) => oldOf.get(name) ?? -1);
  const idOf = numbering();
  const idsOf = (
    children: readonly TileNode[],
    names: readonly string[],
    edited: Iterable<number>,
  ) => {
    const byName = new Set(edited);
    return children.map((child, i) =>
      idOf(
        child.alike === undefined || byName.has(i)
          ? (names[i] as string)
          : `alike ${child.alike} ${whatIs(child)}`,
      ),
    );
  };
  const oldIds = idsOf(oldChildren, oldNames, inPlace.values());
  const newIds = idsOf(newChildren, newNames, inPlace.keys());
  const oldIndexOf = new Array<number>(newIds.length).fill(-1);
  const stays = new Set<number>();
  const taken = new Set<number>();
  for (const [oldIndex, newIndex] of longestCommonRun(oldIds, newIds, own)) {
    oldIndexOf[newIndex] = oldIndex;
    stays.add(newIndex);
    taken.add(oldIndex);
  }
  for (const [i, old] of own.entries()) {
    if (stays.has(i) || old < 0 || taken.has(old)) continue;
    oldIndexOf[i] = old;
    taken.add(old);
  }
  const movable = placesById(
    oldIds,
    [...oldIds.keys()].filter((i) => !taken.has(i)),
  );
  for (const [i, old] of oldIndexOf.entries()) {
    if (old < 0) oldIndexOf[i] = movable.get(newIds[i] as number)?.shift() ?? -1;
  }
  return { oldIndexOf, stays };
}

/** Which tile a node is, where others take turns with it: codegen gives one with a transition an `_at`. */
const whatIs = ({ kind, props }: TileNode): string => `${kind} ${props?._at}`;

/** Whether two nodes in one place are one tile, before and after. */
export const isSameTile = (a: TileNode, b: TileNode): boolean => whatIs(a) === whatIs(b);

/** What tells a child from its siblings, and from another tile that stood in its place. */
export const ownName = (node: TileNode): string =>
  `${node.key === undefined ? `place ${node.place}` : `key ${node.key}`} ${whatIs(node)}`;

/**
 * The rows, new to old, that are where a loop drew them before, though their keys may not say so:
 * a key changes with the value it shows, and one that shows only a part of it counts the rows
 * before. A row whose value was, or now is, in another row has moved. While any has, only a row
 * whose old and new values are in no other is known to be the same one, edited.
 */
function rowsInPlace(
  oldChildren: readonly TileNode[],
  newChildren: readonly TileNode[],
): Map<number, number> {
  const oldRows = new Map(oldChildren.map(({ row }, i) => [row?.at, i]));
  const pairs = newChildren.flatMap(({ row }, i): [number, number][] => {
    const old = row && oldRows.get(row.at);
    return old === undefined ? [] : [[i, old]];
  });
  const oldShown = (i: number) => oldChildren[i]?.row?.shown;
  const newShown = (i: number) => newChildren[i]?.row?.shown;
  const same = new Map(pairs.filter(([i, old]) => newShown(i) === oldShown(old)));
  const settled = new Set(same.values());
  const left = new Set(oldChildren.map((_, i) => (settled.has(i) ? undefined : oldShown(i))));
  const arrived = new Set(newChildren.map((_, i) => (same.has(i) ? undefined : newShown(i))));
  const edited = pairs.filter(
    ([i, old]) => !same.has(i) && !left.has(newShown(i)) && !arrived.has(oldShown(old)),
  );
  return new Map(same.size + edited.length === pairs.length ? pairs : edited);
}

/** Numbers names from 0, one number a name. */
function numbering(): (name: string) => number {
  const ids = new Map<string, number>();
  return (name) => {
    const id = ids.get(name) ?? ids.size;
    ids.set(name, id);
    return id;
  };
}

function placesById(ids: readonly number[], indices: readonly number[]): Map<number, number[]> {
  const places = new Map<number, number[]>();
  for (const i of indices) {
    const id = ids[i] as number;
    const same = places.get(id);
    if (same) same.push(i);
    else places.set(id, [i]);
  }
  return places;
}

/**
 * Past this many pairs to weigh, a node is weighed only against the old one of its own key. A long
 * shuffled list of a few values would otherwise cost more to pair than to draw.
 */
const MAX_CANDIDATES = 1 << 18;

type Link = {
  readonly old: number;
  readonly new: number;
  readonly before: Link | undefined;
  /** Its run's length, and how many pairs of the run have one key, the length weighing more. */
  readonly score: number;
};

/**
 * The `[old, new]` index pairs of a longest common subsequence, and of those the one that pairs the
 * most new nodes with their own old one.
 */
function longestCommonRun(
  olds: readonly number[],
  news: readonly number[],
  ownOf: readonly number[],
): [number, number][] {
  const run: [number, number][] = [];
  let start = 0;
  let oldEnd = olds.length;
  let newEnd = news.length;
  while (start < oldEnd && start < newEnd && ownOf[start] === start) {
    run.push([start, start]);
    start++;
  }
  while (oldEnd > start && newEnd > start && ownOf[newEnd - 1] === oldEnd - 1) {
    run.push([--oldEnd, --newEnd]);
  }
  if (start === oldEnd || start === newEnd) return run;

  const places = placesById(
    olds,
    Array.from({ length: oldEnd - start }, (_, i) => start + i),
  );
  let candidates = 0;
  for (let n = start; n < newEnd; n++) candidates += places.get(news[n] as number)?.length ?? 0;
  const byKeyAlone = candidates > MAX_CANDIDATES;

  const longest = bestBefore(oldEnd - start);
  const perPair = newEnd - start + 1;
  for (let n = start; n < newEnd; n++) {
    const own = ownOf[n] as number;
    const alike = byKeyAlone ? [] : (places.get(news[n] as number) ?? []);
    // Ended before any is entered, so no two pairs of one new node chain onto each other.
    const links = [...new Set(alike).add(own)]
      .filter((old) => old >= start && old < oldEnd)
      .map((old): Link => {
        const before = longest.before(old - start);
        const score = (before?.score ?? 0) + perPair + (old === own ? 1 : 0);
        return { old, new: n, before, score };
      });
    for (const link of links) longest.enter(link.old - start, link);
  }
  for (let link = longest.before(oldEnd - start); link; link = link.before) {
    run.push([link.old, link.new]);
  }
  return run;
}

/** The link of the highest score among those entered at a place before the one asked for. */
function bestBefore(size: number): {
  before(place: number): Link | undefined;
  enter(place: number, link: Link): void;
} {
  // A Fenwick tree: `best[i]` is the best of the places that end at `i - 1`, as many as `i`'s
  // lowest set bit.
  const best = new Array<Link | undefined>(size + 1);
  return {
    before(place) {
      let found: Link | undefined;
      for (let i = place; i > 0; i -= i & -i) {
        const link = best[i];
        if (link && link.score > (found?.score ?? 0)) found = link;
      }
      return found;
    },
    enter(place, link) {
      for (let i = place + 1; i <= size; i += i & -i) {
        if (link.score > (best[i]?.score ?? 0)) best[i] = link;
      }
    },
  };
}
