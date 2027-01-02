import { describe, expect, it } from "vitest";
import { swaps } from "./swaps.mjs";

const applied = (source, pairs) =>
  pairs.reduce((s, [from, to]) => {
    expect(s.split(from)).toHaveLength(2);
    return s.replace(from, () => to);
  }, source);

describe("swaps", () => {
  it.each([
    ["a changed line", "a\nb\nc", "a\nB\nc", [["b", "B"]]],
    ["an added line, found by the one before it", "a\nb", "a\nx\nb", [["a", "a\nx"]]],
    ["a line added at the top, found by the one after it", "a\nb", "x\na\nb", [["a", "x\na"]]],
    ["a removed line, with the one before it", "a\nb\nc", "a\nc", [["a\nb", "a"]]],
    [
      "a line that repeats, with enough before it to be found",
      "a\n}\nb\n}",
      "a\n}\nb\n]",
      [["b\n}", "b\n]"]],
    ],
    [
      "two changes whose surroundings overlap",
      "a\n}\nb\n}\nb\n}",
      "a\n}\nb\n]\nb\n)",
      [["}\nb\n}\nb\n}", "}\nb\n]\nb\n)"]],
    ],
    ["no change", "a", "a", []],
  ])("writes %s", (_, before, after, expected) => {
    const pairs = swaps(before, after);
    expect(pairs).toEqual(expected);
    expect(applied(before, pairs)).toBe(after);
  });
});
