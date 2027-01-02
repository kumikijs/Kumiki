import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { outcomesOf } from "./helpers/outcomes.ts";

const EXAMPLE = regression("expected-slot-wildcard-type");

describe("a <slots.X> in a reducer-test expect, written where a value of X's type goes", () => {
  it("passes as an item, a member, a key, an effect argument, and beside <any-id>", async () => {
    expect(await outcomesOf(EXAMPLE)).toEqual([
      ["a-wildcard-of-the-item-type", true, ""],
      ["a-wildcard-of-the-argument-type", true, ""],
      ["any-id-is-held-to-no-type", true, ""],
    ]);
  });
});
