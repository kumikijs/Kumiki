import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { compile } from "@kumikijs/compiler";
import { resolveCapabilities } from "@kumikijs/compiler/node";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { editedIn } from "./helpers/source.ts";

const EXAMPLE = regression("run-reducer-whole-state-receiver");
const SOURCE = readFileSync(EXAMPLE, "utf8");
const WHY =
  'a chained ".run-reducer" starts from its receiver, which has to be a whole state as "run-reducer" answers it';
const WHOLE_TABLE = `{slots: {count: n, tags: [2, 2, 1], route: {path: "/later"}}}`;

const build = (source: string) =>
  compile(source, {
    runtimeSpecifier: "./runtime.js",
    includeTests: true,
    capabilities: resolveCapabilities(EXAMPLE),
  });

describe("a chained `.run-reducer` starts from a whole state", () => {
  it("runs the example's steps, the whole-table record seeding its step", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass])).toEqual([
      ["two-steps-add-two", true],
      ["a-whole-table-seeds-the-step", true],
    ]);
  });

  it.each([
    [
      "an Int",
      "two-steps-add-two",
      "run-reducer(add).run-reducer(add)",
      "n.run-reducer(add)",
      0,
      `Expected {slots: {…}} but got Int: ${WHY}`,
    ],
    [
      "a table that leaves slots out",
      "a-whole-table-seeds-the-step",
      WHOLE_TABLE,
      "{slots: {count: n}}",
      0,
      `Expected {slots: {…}} with exactly the declared slots and "route" but got a table that leaves out "tags", "route": ${WHY}`,
    ],
    [
      "an `if` branch that is no state",
      "two-steps-add-two",
      "run-reducer(add).run-reducer(add)",
      "(if n > 20 then run-reducer(add) else n).run-reducer(add)",
      "(if n > 20 then run-reducer(add) else ".length,
      `Expected {slots: {…}} but got Int: ${WHY}`,
    ],
  ])("stops the build at a receiver that is %s, where it is written", (_, test, from, to, offset, message) => {
    const edit = editedIn(SOURCE, [`test ${test} =`], from, to);
    const r = build(edit.source);
    expect(r.kind).toBe("fail");
    if (r.kind !== "fail") return;
    expect(r.errors.map((e) => [e.code, e.message, e.pos.line, e.pos.col])).toEqual([
      ["E0201", message, edit.line, edit.col + offset],
    ]);
  });
});
