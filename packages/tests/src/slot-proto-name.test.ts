import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

describe("a slot named __proto__ in a program's tests", () => {
  it("is seeded, expected, rendered and replayed as a slot", async () => {
    const results = await testFile(regression("slot-named-proto"));
    expect(results.map((r) => [r.name, r.pass, r.actual])).toEqual([
      ["bump-from-five", true, 'slots={"__proto__":6} effects=[]'],
      ["bump-from-the-default", true, 'slots={"__proto__":1} effects=[]'],
      ["renders-the-seed", true, 'column(button("Bump"), text("n: 5"))'],
      ["replay-two-bumps", true, undefined],
    ]);
  });
});
