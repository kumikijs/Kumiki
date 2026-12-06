import { readFileSync } from "node:fs";
import { findReferences, load, renameDef, testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { beforeEach, describe, expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { seedCopy } from "./helpers/files.ts";

const EXAMPLE = feature("395-capitalised-effect-references");

/** The example's definitions from its first test on; the header comment spells the renames. */
function tests(source: string): string {
  return source.slice(source.indexOf("\ntest "));
}

const referrers = (path: string, qname: string): string[] =>
  findReferences(load(path), qname).map((r) => r.qname);

describe("an expect.effects entry that names a capitalised effect", () => {
  let path: string;
  beforeEach(() => {
    path = seedCopy(EXAMPLE, "app.kumiki");
  });

  it.each([
    {
      qname: "effect.Archive",
      to: "Stash",
      naming: ["clearing-archives-the-list", "clearing-nothing-archives-it"],
      written: ['effects: [Stash(["Buy"])]', "effects: [Stash]"],
    },
    {
      qname: "effect.Archive",
      to: "stash",
      naming: ["clearing-archives-the-list", "clearing-nothing-archives-it"],
      written: ['effects: [stash(["Buy"])]', "effects: [stash]"],
    },
    {
      qname: "effect.persist",
      to: "Store",
      naming: ["adding-persists-the-list"],
      written: ['effects: [Store(["Buy"])]'],
    },
  ])("$qname -> $to: refs lists the tests before and after, and rename rewrites them", {
    timeout: 30_000,
  }, async ({ qname, to, naming, written }) => {
    const named = naming.map((t) => `test.${t}`);
    expect(referrers(path, qname)).toEqual(expect.arrayContaining(named));

    renameDef(path, qname, to);
    const source = readFileSync(path, "utf8");
    for (const entry of written) expect(tests(source)).toContain(entry);
    expect(errorsOf(source)).toEqual([]);
    expect((await testFile(path)).filter((r) => !r.pass)).toEqual([]);
    expect(referrers(path, `effect.${to}`)).toEqual(expect.arrayContaining(named));
  });
});
