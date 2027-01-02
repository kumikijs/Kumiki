import { describe, expect, it } from "vitest";
import { difference, figure } from "./comparison.ts";

describe("difference", () => {
  it.each([
    { react: 262, kumiki: 133, better: "kumiki", ratio: 1.97 },
    { react: 0.1, kumiki: 0.25, better: "react", ratio: 2.5 },
    { react: 103, kumiki: 100, better: null, ratio: 1.03 },
    { react: 7, kumiki: 7, better: null, ratio: 1 },
  ])("of React $react and Kumiki $kumiki is $better by $ratio", ({ better, ratio, ...measure }) => {
    const found = difference(measure);
    expect(found.better).toBe(better);
    expect(found.ratio).toBeCloseTo(ratio, 2);
  });
});

describe("figure", () => {
  it.each([
    [10628, undefined, "10,628"],
    [70.7, "KB", "70.7 KB"],
    [0.1234, "$", "$0.123"],
  ])("writes %d in %s as %s", (value, unit, text) => {
    expect(figure(value, unit)).toBe(text);
  });
});
