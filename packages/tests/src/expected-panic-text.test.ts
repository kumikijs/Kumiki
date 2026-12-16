import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { writeSource } from "./helpers/load.ts";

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

  it("fails when the Text built from the slots is not in the message", async () => {
    const wrong = readFileSync(EXAMPLE, "utf8").replace(
      'expect = {panic: "Index " + at.show}',
      'expect = {panic: "Index " + (at + 1).show}',
    );
    const results = await testFile(writeSource("expected-panic-text-off-by-one", wrong));
    const failed = results.find((r) => r.name === "the-message-names-the-index");
    expect([failed?.pass, failed?.diffAt, failed?.expected]).toEqual([
      false,
      "(panic)",
      'panic: "Index 6"',
    ]);
  });
});
