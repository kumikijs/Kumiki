import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = feature("382-expected-slot-wildcard-type");

describe("a <slots.X> in a reducer-test expect, written where a value of X's type goes", () => {
  it("passes as an item, a member, a key, an effect argument, and beside <any-id>", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.diffAt])).toEqual([
      ["a-wildcard-of-the-item-type", true, ""],
      ["a-wildcard-of-the-argument-type", true, ""],
      ["any-id-is-held-to-no-type", true, ""],
    ]);
  });
});
