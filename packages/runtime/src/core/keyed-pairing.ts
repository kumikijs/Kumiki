import type { TileNode } from "./types.ts";

export type KeyedPairing = {
  /** For each new child, the index of the old child whose element it takes, or -1 for a newcomer. */
  readonly oldIndexOf: readonly number[];
  /** The indices of the new children whose elements stay where they are. */
  readonly stays: ReadonlySet<number>;
};

/**
 * Pairs new children with old ones of the same `key`, and nodes a loop marks `alike` with any old
 * one alike, choosing so that the most elements stay where they are and, among those choices, so
 * that the most go to the child that has their `key`.
 */
export function pairKeyedChildren(
  oldChildren: readonly TileNode[],
  newChildren: readonly TileNode[],
): KeyedPairing {
  const idOf = identities();
  const oldIds = oldChildren.map(idOf);
  const newIds = newChildren.map(idOf);
  const oldPlaceOf = new Map(oldChildren.map((child, i) => [child.key, i]));
  /** For each new child, the old one with its key, or -1. */
  const sameKey = newChildren.map((child) => oldPlaceOf.get(child.key) ?? -1);
  const oldIndexOf = new Array<number>(newIds.length).fill(-1);
  const stays = new Set<number>();
  const taken = new Set<number>();
  for (const [oldIndex, newIndex] of longestCommonRun(oldIds, newIds, sameKey)) {
    oldIndexOf[newIndex] = oldIndex;
    stays.add(newIndex);
    taken.add(oldIndex);
  }
  for (const [i, old] of sameKey.entries()) {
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

/** Numbers children so that two share a number when either may take the other's element. */
function identities(): (child: TileNode) => number {
  const byKey = new Map<string | undefined, number>();
  const byAlike = new Map<string | undefined, number>();
  return (child) => {
    // Apart, so an author's key that spells a loop's `alike` is still its own.
    const [ids, name] = child.alike === undefined ? [byKey, child.key] : [byAlike, child.alike];
    const known = ids.get(name);
    if (known !== undefined) return known;
    const id = byKey.size + byAlike.size;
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
 * most new nodes with their `sameKey` old one.
 */
function longestCommonRun(
  olds: readonly number[],
  news: readonly number[],
  sameKey: readonly number[],
): [number, number][] {
  const run: [number, number][] = [];
  let start = 0;
  let oldEnd = olds.length;
  let newEnd = news.length;
  while (start < oldEnd && start < newEnd && sameKey[start] === start) {
    run.push([start, start]);
    start++;
  }
  while (oldEnd > start && newEnd > start && sameKey[newEnd - 1] === oldEnd - 1) {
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
    const own = sameKey[n] as number;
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
