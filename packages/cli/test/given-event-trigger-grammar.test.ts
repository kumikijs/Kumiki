import { findReferences, load, testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { renamed, seedCopy } from "./helpers/files.ts";

const EXAMPLE = regression("given-event-names-the-trigger");
const TESTS = ["panel-counts-its-mount", "crash-says-what-panicked"];

/** The example's test definitions; the header comment mentions the tile too. */
const testDefs = (source: string): string => source.slice(source.indexOf(`test ${TESTS[0]} =`));

describe("a test's `given.event` that names a tile lifecycle event", () => {
  it("is a reference to the tile, so refs lists the test that writes one", () => {
    const refs = findReferences(load(seedCopy(EXAMPLE, "app.kumiki")), "tile.Panel");
    expect(refs.filter((r) => r.layer === "test").map((r) => r.name)).toEqual([TESTS[0]]);
  });

  it("is rewritten by rename, leaving a file that checks with tests that pass", {
    timeout: 30_000,
  }, async () => {
    const path = seedCopy(EXAMPLE, "app.kumiki");
    const after = renamed(path, "tile.Panel", "Drawer");
    expect(testDefs(after)).toContain("event: {type: tile.mount(Drawer)}}");
    expect(testDefs(after)).not.toContain("Panel");
    expect(errorsOf(after)).toEqual([]);
    expect((await testFile(path)).map((r) => `${r.name}:${r.pass}`)).toEqual(
      TESTS.map((t) => `${t}:true`),
    );
  });
});
