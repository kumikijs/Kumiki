import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = regression("a-test-takes-nan-as-the-same-as-nan");

describe("a test takes NaN as the same as NaN", () => {
  it("runs the example's tests as written", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.actual])).toEqual([
      ["save-emits-the-slot", true, ""],
      ["copy-copies-the-slot", true, ""],
      ["copy-writes-a-record-holding-nan", true, ""],
      ["pick-renders-the-slot", true, ""],
    ]);
  });
});
