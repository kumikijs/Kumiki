import { readFileSync } from "node:fs";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { writeSource } from "./helpers/load.ts";
import { outcomesOf } from "./helpers/outcomes.ts";
import { editedIn } from "./helpers/source.ts";

const EXAMPLE = regression("expected-effect-entry");
const SOURCE = readFileSync(EXAMPLE, "utf8");

describe("an `expect.effects` entry names the effect it expects, whatever its case", () => {
  it("passes the example's tests, bare and called, lower-case and capitalised", async () => {
    expect(await outcomesOf(EXAMPLE)).toEqual([
      ["a-call-then-a-bare-name", true, ""],
      ["a-bare-name-then-a-call", true, ""],
    ]);
  });

  it.each([
    ["a capitalised call", "a-bare-name-then-a-call", "Audit(5)", "Audit(6)", "effects[1].args"],
    ["a lower-case call", "a-call-then-a-bare-name", "persist(1)", "persist(2)", "effects[0].args"],
  ])("fails on %s's argument, at the argument", async (_what, test, from, to, diffAt) => {
    const { source } = editedIn(SOURCE, [`test ${test} =`], from, to);
    const path = writeSource(`expected-effect-entry/${test}`, source);
    const outcomes = await outcomesOf(path);
    expect(outcomes.find(([name]) => name === test)).toEqual([test, false, diffAt]);
  });
});
