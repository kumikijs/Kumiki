import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = feature("387-expected-panic-text");

describe("a reducer-test's expect.panic, written as a Text", () => {
  it("passes as a literal part of the message and as a Text built from the slots", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.diffAt])).toEqual([
      ["past-the-end-panics", true, ""],
      ["the-message-names-the-index", true, ""],
      ["in-range-shows-the-item", true, ""],
    ]);
  });
});
