import { readFileSync } from "node:fs";
import { findReferences, load, renameDef, testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { seedCopy } from "./helpers/files.ts";

it("renames an effect where its requests are asked about", { timeout: 30_000 }, async () => {
  const path = seedCopy(feature("106-running-effect"), "app.kumiki");
  const asking = findReferences(load(path), "effect.remove-note").map((r) => r.qname);
  expect(asking).toEqual(expect.arrayContaining(["tile.RemoveBtn", "test.removes-a-note-once"]));

  renameDef(path, "effect.remove-note", "drop");
  const source = readFileSync(path, "utf8");
  expect(source).toContain("if drop.running($1.id) then");
  expect(source).toContain("running: [drop(1)]");
  expect(errorsOf(source)).toEqual([]);
  expect((await testFile(path)).map((r) => r.pass)).toEqual([true, true, true]);
});
