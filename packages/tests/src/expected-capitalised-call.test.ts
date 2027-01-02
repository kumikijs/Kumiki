import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { writeSource } from "./helpers/load.ts";
import { editedIn } from "./helpers/source.ts";

const EXAMPLE = regression("expected-capitalised-call");
const SOURCE = readFileSync(EXAMPLE, "utf8");

describe("a capitalised effect in `expect.effects` takes the arguments its emit takes", () => {
  it("passes the example's tests, called with none, called with one, and bare", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.diffAt])).toEqual([
      ["clear-takes-no-argument", true, ""],
      ["save-takes-its-one-argument", true, ""],
      ["a-bare-entry-names-the-effect", true, ""],
    ]);
  });

  it("refuses `Audit()`, written with parentheses, for the argument `Audit` takes", async () => {
    const test = "save-takes-its-one-argument";
    const { source, line, col } = editedIn(SOURCE, [`test ${test} =`], "Audit(1)", "Audit()");
    const path = writeSource(`expected-capitalised-call/${test}`, source);
    await expect(testFile(path)).rejects.toThrow(
      `error E0213 call-arity-mismatch at ${line}:${col}: Effect "Audit" expects 1 argument(s) but got 0`,
    );
  });
});
