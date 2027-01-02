import { findReferences, load, testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { renamed, seedCopy } from "./helpers/files.ts";

const EXAMPLE = regression("given-event-effect-outcome");
const TESTS = ["saved-says-so", "failed-says-so"];

/** The example's test definitions; the header comment mentions the effect too. */
const testDefs = (source: string): string => source.slice(source.indexOf(`test ${TESTS[0]} =`));

describe("a test's `given.event` that writes an effect's outcome", () => {
  it("is a reference to the effect, so refs lists each test that writes one", () => {
    const refs = findReferences(load(seedCopy(EXAMPLE, "app.kumiki")), "effect.persist");
    expect(refs.filter((r) => r.layer === "test").map((r) => r.name)).toEqual(TESTS);
  });

  it("is rewritten by rename, leaving a file that checks with tests that pass", {
    timeout: 30_000,
  }, async () => {
    const path = seedCopy(EXAMPLE, "app.kumiki");
    const after = renamed(path, "effect.persist", "store");
    expect(testDefs(after)).toContain("event: {type: store.ok}}");
    expect(testDefs(after)).toContain("event: {type: store.err}}");
    expect(testDefs(after)).not.toContain("persist");
    expect(errorsOf(after)).toEqual([]);
    expect((await testFile(path)).map((r) => `${r.name}:${r.pass}`)).toEqual(
      TESTS.map((t) => `${t}:true`),
    );
  });
});
