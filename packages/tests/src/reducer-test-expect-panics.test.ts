import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { writeSource } from "./helpers/load.ts";
import { outcomesOf } from "./helpers/outcomes.ts";
import { editedIn } from "./helpers/source.ts";

const EXAMPLE = regression("reducer-test-expect-panics");
const SOURCE = readFileSync(EXAMPLE, "utf8");

/** The example with the first `from` in `test`'s `expect` replaced by `to`, and that test's result. */
async function runWith(test: string, from: string, to: string) {
  const source = editedIn(SOURCE, [`test ${test} =`, "expect ="], from, to).source;
  const results = await testFile(writeSource(`reducer-test-expect-panics/${test}`, source));
  return results.find((r) => r.name === test);
}

describe("a reducer-test whose expect panics", () => {
  it("passes every test the example writes", async () => {
    expect(await outcomesOf(EXAMPLE)).toEqual([
      ["take-shows-the-item", true, ""],
      ["take-past-the-end-panics", true, ""],
      ["take-past-the-end-panics-mocked", true, ""],
    ]);
  });

  // In the last two the reducer panics too, with "Index 5 …": the expectation's panic is the one reported.
  it.each([
    ["take-shows-the-item", "items[1].show", "items[5].show", 5],
    ["take-past-the-end-panics", '"out of range"', '"Index " + items[9].show', 9],
    ["take-past-the-end-panics-mocked", '"out of range"', '"Index " + items[9].show', 9],
  ])("fails %s at (expect), with the expectation's panic", async (test, from, to, index) => {
    expect(await runWith(test, from, to)).toEqual({
      name: test,
      pass: false,
      expected: "an expect that evaluates",
      actual: `panic: "Index ${index} is out of range for a List of length 2"`,
      diffAt: "(expect)",
      ms: expect.any(Number),
    });
  });
});
