import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = feature("380-expected-emit-arguments");

describe("an expect.effects entry written with the arguments its emit takes", () => {
  it("passes for an in=Unit effect, a one-argument effect, navigate-back() and a bare entry", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.diffAt])).toEqual([
      ["wipe-takes-no-argument", true, ""],
      ["save-takes-its-one-argument", true, ""],
      ["navigate-back-takes-no-argument", true, ""],
      ["a-bare-entry-names-the-effect", true, ""],
    ]);
  });
});
