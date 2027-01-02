import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { outcomesOf } from "./helpers/outcomes.ts";

const EXAMPLE = regression("replay-mock-outcome-value");

describe("a replay mock's outcome carries one value", () => {
  it("replays the example's recorded log as its test is written", async () => {
    expect(await outcomesOf(EXAMPLE)).toEqual([["replay-persist", true, ""]]);
  });
});
