import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { expect, it } from "vitest";

const EXAMPLE = regression("test-seed-reads-declared-values");

it("passes every test of a file whose seeds read slots and the route, in the order written", {
  timeout: 30_000,
}, async () => {
  expect((await testFile(EXAMPLE)).map((r) => `${r.name}:${r.pass}`)).toEqual([
    "seed-reads-the-route:true",
    "leaves-a-word:true",
    "seed-reads-the-word:true",
    "tile-seed-reads-the-word:true",
  ]);
});
