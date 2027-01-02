import { readFileSync } from "node:fs";
import { findReferences, load, renameDef, testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { seedCopy } from "./helpers/files.ts";

it.each([
  {
    member: "running",
    example: "106-running-effect",
    effect: "remove-note",
    readers: ["tile.RemoveBtn", "test.removes-a-note-once"],
    written: ["if drop.running($1.id) then", "running: [drop(1)]"],
  },
  {
    member: "refetch",
    example: "107-shared-request",
    effect: "load-user",
    readers: ["reducer.renamed", "test.a-rename-loads-the-user-again"],
    written: ["emit drop.refetch($user.id)", "effects: [drop.refetch(1)]"],
  },
])("renames an effect where its .$member is written", {
  timeout: 30_000,
}, async ({ example, effect, readers, written }) => {
  const path = seedCopy(feature(example), "app.kumiki");
  const referring = findReferences(load(path), `effect.${effect}`).map((r) => r.qname);
  expect(referring).toEqual(expect.arrayContaining(readers));

  renameDef(path, `effect.${effect}`, "drop");
  const source = readFileSync(path, "utf8");
  for (const text of written) expect(source).toContain(text);
  expect(errorsOf(source)).toEqual([]);
  expect((await testFile(path)).filter((r) => !r.pass)).toEqual([]);
});
