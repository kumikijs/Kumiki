import { describe, expect, it } from "vitest";
import { allIdentified, pairKeyedChildren } from "../src/core/keyed-pairing.ts";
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

  it("pairs nodes with no `alike` by their key alone", () => {
    const { oldIndexOf, stays } = pairKeyedChildren(keyed("abc"), keyed("cabd"));
    expect(oldIndexOf).toEqual([2, 0, 1, -1]);
    expect([...stays].sort()).toEqual([1, 2]);
  });

  it("pairs nodes with no key by their place, beside any that have one", () => {
    const at = (place: number): TileNode => ({ kind: "text", text: `at ${place}`, place });
    const { oldIndexOf, stays } = pairKeyedChildren(
      [at(0), ...looped("ab"), at(2)],
      [at(0), at(1), ...looped("ba"), at(2)],
    );
    expect(oldIndexOf).toEqual([0, -1, 2, 1, 3]);
    expect(stays.size).toBe(3);
  });

  it("never pairs a place with a key of the same digits", () => {
    const placed: TileNode = { kind: "text", text: "a", place: 1 };
    const author: TileNode = { kind: "text", text: "a", key: "1" };
    expect(pairKeyedChildren([placed], [author]).oldIndexOf).toEqual([-1]);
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

describe("allIdentified", () => {
  const node = (identity: { key?: string; place?: number }): TileNode => ({
    kind: "text",
    text: "a",
    ...identity,
  });

  it.each<[string, (TileNode | null)[], boolean]>([
    ["a key or a place on each", [node({ key: "a" }), node({ place: 0 })], true],
    ["a node with neither", [node({ key: "a" }), node({})], false],
    ["a hole", [node({ key: "a" }), null], false],
    ["no node", [], false],
  ])("answers for %s", (_what, nodes, answer) => {
    expect(allIdentified(nodes)).toBe(answer);
  });
});
