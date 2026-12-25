import { describe, expect, it } from "vitest";
import { pairKeyedChildren } from "../src/core/keyed-pairing.ts";
import type { TileNode } from "../src/core/types.ts";

/** One node per letter, as a loop writes them: equal letters are alike, and keyed apart. */
function looped(letters: string): TileNode[] {
  const seen = new Map<string, number>();
  return [...letters].map((letter) => {
    const nth = (seen.get(letter) ?? 0) + 1;
    seen.set(letter, nth);
    return { kind: "text", text: letter, key: `L|${nth}|${letter}`, alike: `L||${letter}` };
  });
}

const keyed = (letters: string): TileNode[] =>
  [...letters].map((letter) => ({ kind: "text", text: letter, key: letter }));

const pair = (from: string, to: string) => {
  const { oldIndexOf, stays } = pairKeyedChildren(looped(from), looped(to));
  return { oldIndexOf, moved: oldIndexOf.filter((old, i) => old >= 0 && !stays.has(i)).length };
};

/** How many elements a pairing reuses and leaves in place, once each reuse is found legal. */
function sound(from: string, to: string): { reused: number; staying: number } {
  const { oldIndexOf, stays } = pairKeyedChildren(looped(from), looped(to));
  const taken = oldIndexOf.flatMap((old, i) => (old < 0 ? [] : [{ old, new: i }]));
  const staying = taken.filter((pair) => stays.has(pair.new));
  if (new Set(taken.map((pair) => pair.old)).size < taken.length) throw new Error("taken twice");
  if (taken.some((pair) => from[pair.old] !== to[pair.new]))
    throw new Error("took another value's");
  if (staying.some((pair, i) => i > 0 && pair.old < (staying[i - 1]?.old ?? 0))) {
    throw new Error("elements out of order stay in place");
  }
  return { reused: taken.length, staying: stays.size };
}

function reusable(from: string, to: string): number {
  const count = (word: string, letter: string): number => word.split(letter).length - 1;
  return [...new Set(from)].reduce((n, c) => n + Math.min(count(from, c), count(to, c)), 0);
}

/** The length of a longest common subsequence, by the textbook table. */
function commonLength(a: string, b: string): number {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  const at = (i: number, j: number): number => (table[i] as number[])[j] as number;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      (table[i] as number[])[j] =
        a[i - 1] === b[j - 1] ? at(i - 1, j - 1) + 1 : Math.max(at(i - 1, j), at(i, j - 1));
    }
  }
  return at(a.length, b.length);
}

function wordsOf(alphabet: string, longest: number): string[] {
  let words = [""];
  const all: string[] = [];
  for (let n = 0; n < longest; n++) {
    words = words.flatMap((w) => [...alphabet].map((c) => w + c));
    all.push(...words);
  }
  return all;
}

describe("pairKeyedChildren", () => {
  it.each<[string, string, string, number[], number]>([
    ["no change", "aba", "aba", [0, 1, 2], 0],
    ["the first of two equal removed", "aba", "ba", [1, 2], 0],
    ["an equal inserted before", "aba", "aaba", [0, -1, 1, 2], 0],
    ["equals removed at both ends", "abacad", "bacd", [1, 2, 3, 5], 0],
    ["an equal moved past the others", "abca", "bcaa", [1, 2, 0, 3], 1],
    ["every node replaced", "aba", "cc", [-1, -1], 0],
  ])("%s: %s to %s", (_what, from, to, oldIndexOf, moved) => {
    expect(pair(from, to)).toEqual({ oldIndexOf, moved });
  });

  it("reuses as many elements as it can and moves the fewest, for every short list", () => {
    const words = wordsOf("ab", 4).concat(wordsOf("abc", 3));
    for (const from of words) {
      for (const to of words) {
        expect(sound(from, to), `${from} to ${to}`).toEqual({
          reused: reusable(from, to),
          staying: commonLength(from, to),
        });
      }
    }
  });

  it("keeps every element for its own key through a stable sort, for every short list", () => {
    for (const from of wordsOf("abc", 5)) {
      const to = [...from].sort().join("");
      const olds = looped(from).map((node) => node.key);
      expect(pair(from, to).oldIndexOf, `${from} to ${to}`).toEqual(
        looped(to).map((node) => olds.indexOf(node.key)),
      );
    }
  });

  it("takes no element from a node that keeps its key when a row beside it goes", () => {
    // The two groups of a nested loop, each holding an `a`: the second loses its own `b`.
    const at = (group: number, letter: string): TileNode => ({
      kind: "text",
      text: letter,
      key: `["G|${group}|g","L|1|${letter}"]`,
      alike: `["G||g","L||${letter}"]`,
    });
    const { oldIndexOf } = pairKeyedChildren(
      [at(1, "a"), at(1, "b"), at(2, "a"), at(2, "b")],
      [at(1, "b"), at(2, "a"), at(2, "b")],
    );
    expect(oldIndexOf).toEqual([1, 2, 3]);
  });

  it("keeps the element of a node whose key stays where its `alike` goes", () => {
    // An empty List of records that takes its first: the key still shows `[]`, and no longer all.
    const after: TileNode = { kind: "text", text: "a", key: "L|1|a" };
    expect(pairKeyedChildren(looped("a"), [after]).oldIndexOf).toEqual([0]);
  });

  it("pairs nodes with no `alike` by their key alone", () => {
    const { oldIndexOf, stays } = pairKeyedChildren(keyed("abc"), keyed("cabd"));
    expect(oldIndexOf).toEqual([2, 0, 1, -1]);
    expect([...stays].sort()).toEqual([1, 2]);
  });

  it("never pairs a key with an `alike` of the same spelling", () => {
    const loop: TileNode = { kind: "text", text: "a", key: "L|1|a", alike: "L||a" };
    const author: TileNode = { kind: "text", text: "a", key: "L||a" };
    expect(pairKeyedChildren([loop], [author]).oldIndexOf).toEqual([-1]);
  });

  it("still reuses every element of a long shuffled list of two values", () => {
    const from = "ab".repeat(1500);
    const to = `${"b".repeat(700)}${"a".repeat(1500)}${"b".repeat(800)}`;
    expect(sound(from, to).reused).toBe(3000);
  });
});
