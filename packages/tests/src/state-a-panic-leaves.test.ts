import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { expect, it } from "vitest";
import { writeSource } from "./helpers/load.ts";
import { editedIn } from "./helpers/source.ts";

const SOURCE = readFileSync(regression("state-a-panic-leaves"), "utf8");
const TEST = "a-lost-save-settles";

// Each edit makes one part of the expectation false and leaves the others true.
it.each([
  ["another message", 'panic: "save failed: the disk is full"', 'panic: "offline"', "(panic)"],
  ["another value", "pending: false", "pending: true", "slots.pending"],
  ["an emit no reducer left", "effects: []", "effects: [save]", "effects.length"],
  ["no panic", 'err("the disk is full")', "ok(())", "(panic)"],
])("a test that expects a panic and a state fails on %s", async (what, from, to, diffAt) => {
  const source = editedIn(SOURCE, [`test ${TEST} =`], from, to).source;
  const results = await testFile(writeSource(`state-a-panic-leaves/${what}`, source));
  expect(results.find((r) => r.name === TEST)).toMatchObject({ pass: false, diffAt });
});
