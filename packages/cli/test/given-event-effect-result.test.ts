import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = regression("given-event-effect-result");

describe("a test's `given.event` that writes an effect's result", () => {
  it("hands the result to the reducer, so the example's tests pass as written", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.actual])).toEqual([
      ["saved-names-the-note", true, ""],
      ["failed-says-why", true, ""],
    ]);
  });
});
