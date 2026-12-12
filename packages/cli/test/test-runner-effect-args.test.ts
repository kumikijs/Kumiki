import { describe, expect, it } from "vitest";
import { failureLines, runTestsSource } from "../src/smoke.ts";
import { defined } from "./helpers/defined.ts";
import { expectsPersist } from "./helpers/sources.ts";

describe("a reducer-test that fails on an effect's arguments", () => {
  it.each([
    ["a literal argument", "persist(2)", "  diff at:  effects[0].args  [2] -> [10]"],
    [
      "a <slots.X> argument, as that slot's final value",
      "persist(<slots.n>)",
      "  diff at:  effects[0].args  [1] -> [10]",
    ],
  ])("prints both argument lists for %s", async (_case, entry, line) => {
    const [result] = await runTestsSource(expectsPersist(entry));
    expect(failureLines(defined(result, "the test"))).toContain(line);
  });
});
