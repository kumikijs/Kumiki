import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { outcomesOf } from "./helpers/outcomes.ts";

const EXAMPLE = regression("test-route-reducer-reads-the-seeded-route");

describe("a test hands a route reducer the route it seeds as $route", () => {
  it("runs the example's tests as written", async () => {
    expect(await outcomesOf(EXAMPLE)).toEqual([
      ["enter-reads-the-seeded-route", true, ""],
      ["leave-reads-a-partial-route", true, ""],
      ["error-reads-it-beside-mocks", true, ""],
      ["enter-reads-the-empty-route", true, ""],
      ["a-chained-step-reads-the-route", true, ""],
    ]);
  });
});
