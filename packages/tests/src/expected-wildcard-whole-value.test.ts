import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { outcomesOf } from "./helpers/outcomes.ts";

const EXAMPLE = regression("expected-wildcard-whole-value");

describe("a wildcard in a reducer-test expect, written as a whole value the test compares", () => {
  it("passes as an item, a payload, a field and an effect argument, and beside a written-out value", async () => {
    expect(await outcomesOf(EXAMPLE)).toEqual([
      ["the-wildcard-is-a-whole-value", true, ""],
      ["a-computed-value-is-written-out", true, ""],
    ]);
  });
});
