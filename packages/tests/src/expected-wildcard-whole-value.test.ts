import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = feature("386-expected-wildcard-whole-value");

describe("a wildcard in a reducer-test expect, written as a whole value the test compares", () => {
  it("passes as an item, a payload, a field and an effect argument, and beside a written-out value", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.diffAt])).toEqual([
      ["the-wildcard-is-a-whole-value", true, ""],
      ["a-computed-value-is-written-out", true, ""],
    ]);
  });
});
