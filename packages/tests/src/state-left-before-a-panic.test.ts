import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { expect, it } from "vitest";
import { writeSource } from "./helpers/load.ts";
import { editedIn } from "./helpers/source.ts";

const SOURCE = readFileSync(feature("450-state-left-before-a-panic"), "utf8");
const TEST = "the-flag-stays-up";

// Each edit makes one part of the expectation false and leaves the others true.
it.each([
  ["another message", '"save failed: the disk is full"', '"save failed: offline"', "(panic)"],
  ["another value", "pending: true", "pending: false", "slots.pending"],
  ["an emit no reducer left", "effects: []", "effects: [save]", "effects.length"],
  ["no panic", 'err("the disk is full")', "ok(())", "(panic)"],
])("a test that expects a panic and a state fails on %s", async (what, from, to, diffAt) => {
  const source = editedIn(SOURCE, [`test ${TEST} =`], from, to).source;
  const results = await testFile(writeSource(`state-left-before-a-panic/${what}`, source));
  expect(results.find((r) => r.name === TEST)).toMatchObject({ pass: false, diffAt });
});
