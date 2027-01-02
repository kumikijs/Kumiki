import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { outcomesOf } from "./helpers/outcomes.ts";

const EXAMPLE = regression("expected-emit-arguments");

describe("an expect.effects entry written with the arguments its emit takes", () => {
  it("passes for an in=Unit effect, a one-argument effect, navigate-back() and a bare entry", async () => {
    expect(await outcomesOf(EXAMPLE)).toEqual([
      ["wipe-takes-no-argument", true, ""],
      ["save-takes-its-one-argument", true, ""],
      ["navigate-back-takes-no-argument", true, ""],
      ["a-bare-entry-names-the-effect", true, ""],
    ]);
  });
});
