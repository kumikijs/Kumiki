import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = regression("mock-outcome-arguments");

describe("mock outcomes written with one payload, and a delay with its ms and one outcome", () => {
  it("pass, and each payload reaches its reducer", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.diffAt])).toEqual([
      ["a-unit-ok-carries-unit", true, ""],
      ["an-err-carries-its-text", true, ""],
      ["a-delay-takes-ms-and-one-outcome", true, ""],
    ]);
  });
});
