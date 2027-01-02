import { describe, expect, it } from "vitest";
import { boundedJson } from "../src/wire.ts";

const items = (n: number): { id: number }[] => Array.from({ length: n }, (_, id) => ({ id }));
const bounded = (record: Record<string, unknown>, room: number) => {
  const answer = boundedJson(record, room);
  expect(answer.length).toBeLessThanOrEqual(room);
  return JSON.parse(answer);
};

describe("boundedJson", () => {
  it("gives a record that fits as it is", () => {
    expect(bounded({ errors: items(3) }, 1_000)).toEqual({ errors: items(3) });
  });

  it("cuts the end of the longest lists, and counts what is left out of each", () => {
    const { errors, warnings, few, leftOut } = bounded(
      { errors: items(400), warnings: items(300), few: items(2) },
      2_000,
    );
    expect(few).toEqual(items(2));
    expect(errors).toEqual(items(errors.length));
    expect(leftOut).toEqual({ errors: 400 - errors.length, warnings: 300 - warnings.length });
    expect(Math.min(errors.length, warnings.length)).toBeGreaterThan(10);
  });

  it("cuts the list within the only item of a list rather than the item", () => {
    const { refused, leftOut } = bounded({ refused: [{ why: { added: items(400) } }] }, 1_000);
    const { added } = refused[0].why;
    expect(added.length).toBeGreaterThan(10);
    expect(leftOut).toEqual({ "refused.0.why.added": 400 - added.length });
  });
});
