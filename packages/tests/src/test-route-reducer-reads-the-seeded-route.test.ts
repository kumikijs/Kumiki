import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = feature("410-test-route-reducer-reads-the-seeded-route");

describe("a test hands a route reducer the route it seeds as $route", () => {
  it("runs the example's tests as written", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.actual])).toEqual([
      ["enter-reads-the-seeded-route", true, ""],
      ["leave-reads-a-partial-route", true, ""],
      ["error-reads-it-beside-mocks", true, ""],
      ["enter-reads-the-empty-route", true, ""],
      ["a-chained-step-reads-the-route", true, ""],
    ]);
  });
});
