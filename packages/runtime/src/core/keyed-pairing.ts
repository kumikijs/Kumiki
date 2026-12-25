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
    nodes.every((n) => typeof n?.key === "string" || typeof n?.place === "number")
  );
}

/**
 * Pairs new children with old ones of the same `key`, or of the same `place` where they have none,
 * and nodes a loop marks `alike` with any old one alike, choosing so that the most elements stay
 * where they are.
 */
export function pairKeyedChildren(
  oldChildren: readonly TileNode[],
  newChildren: readonly TileNode[],
): KeyedPairing {
  const idOf = identities();
  const oldIds = oldChildren.map(idOf);
  const newIds = newChildren.map(idOf);
  const oldIndexOf = new Array<number>(newIds.length).fill(-1);
  const stays = new Set<number>();
  const taken = new Set<number>();
  for (const [oldIndex, newIndex] of longestCommonRun(oldIds, newIds)) {
    oldIndexOf[newIndex] = oldIndex;
    stays.add(newIndex);
    taken.add(oldIndex);
  }
  const movable = placesById(
    oldIds,
    [...oldIds.keys()].filter((i) => !taken.has(i)),
  );
  for (let i = 0; i < newIds.length; i++) {
    if (!stays.has(i)) oldIndexOf[i] = movable.get(newIds[i] as number)?.shift() ?? -1;
  }
  return { oldIndexOf, stays };
}

/** Numbers children so that two share a number when either may take the other's element. */
function identities(): (child: TileNode) => number {
  // Apart, so an author's key that spells a loop's `alike` is still its own.
  const byAlike = new Map<string, number>();
  const byKeyOrPlace = new Map<string | number | undefined, number>();
  const idIn = <T>(ids: Map<T, number>, name: T): number => {
    const id = ids.get(name) ?? byAlike.size + byKeyOrPlace.size;
    ids.set(name, id);
    return id;
  };
  return ({ alike, key, place }) =>
    alike === undefined ? idIn(byKeyOrPlace, key ?? place) : idIn(byAlike, alike);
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

/** The one of an id's `places`, which descend, that has the occurrence each call asks for next. */
function sameOccurrence(places: ReadonlyMap<number, readonly number[]>): (id: number) => number[] {
  const asked = new Map<number, number>();
  return (id) => {
    const nth = (asked.get(id) ?? 0) + 1;
    asked.set(id, nth);
    const place = places.get(id)?.at(-nth);
    return place === undefined ? [] : [place];
  };
}

/**
 * Past this many pairs to weigh, a node is weighed only against the old one of its own occurrence.
 * A long shuffled list of a few values would otherwise cost more to pair than to draw.
 */
const MAX_CANDIDATES = 1 << 18;

type Link = { readonly old: number; readonly new: number; readonly before: Link | undefined };

/** The `[old, new]` index pairs of a longest common subsequence. */
function longestCommonRun(olds: readonly number[], news: readonly number[]): [number, number][] {
  const run: [number, number][] = [];
  let start = 0;
  let oldEnd = olds.length;
  let newEnd = news.length;
  while (start < oldEnd && start < newEnd && olds[start] === news[start]) {
    run.push([start, start]);
    start++;
  }
  while (oldEnd > start && newEnd > start && olds[oldEnd - 1] === news[newEnd - 1]) {
    run.push([--oldEnd, --newEnd]);
  }
  if (start === oldEnd || start === newEnd) return run;

  // Descending, so no two pairs of one new node chain onto each other.
  const places = placesById(
    olds,
    Array.from({ length: oldEnd - start }, (_, i) => oldEnd - 1 - i),
  );
  let candidates = 0;
  for (let n = start; n < newEnd; n++) candidates += places.get(news[n] as number)?.length ?? 0;
  const candidatesOf =
    candidates > MAX_CANDIDATES ? sameOccurrence(places) : (id: number) => places.get(id) ?? [];

  // `ends[k]` ends the run of k + 1 pairs whose last old index is the lowest.
  const ends: Link[] = [];
  for (let n = start; n < newEnd; n++) {
    for (const old of candidatesOf(news[n] as number)) {
      let lo = 0;
      let hi = ends.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((ends[mid] as Link).old < old) lo = mid + 1;
        else hi = mid;
      }
      ends[lo] = { old, new: n, before: ends[lo - 1] };
    }
  }
  for (let link = ends.at(-1); link; link = link.before) run.push([link.old, link.new]);
  return run;
}
