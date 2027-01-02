import { describe, expect, it } from "vitest";
import { checkSource, codesOf } from "./helpers/diagnostics.ts";
import { EXPECT, reducerTest, withTest } from "./helpers/test-layer.ts";

const TIME = `Time.parse("2026-03-07T09:00:00Z").get`;
const ENV = `time: ${TIME}, random: [0.5, 0], fresh: ["a"]`;

const messagesOf = (given: string): string[] =>
  checkSource(reducerTest(given, EXPECT)).map((e) => `${e.code} ${e.message}`);

describe("what a test gives of the environment", () => {
  it.each([
    ["reducer-test", reducerTest(`{${ENV}}`, EXPECT)],
    [
      "tile-test",
      withTest(`    tile-test Greeting given={in: "Ada", ${ENV}} expect=heading("Hi, Ada")`),
    ],
    [
      "property-test",
      withTest(`    property-test for-all={n: Int} given={${ENV}} invariant=double(n) == n * 2`),
    ],
  ])("is a section of a %s", (_, source) => {
    expect(codesOf(source)).toEqual([]);
  });

  it.each([
    [`{time: "2026-03-07"}`, "E0201 Expected Time but got Text"],
    ["{random: 0.5}", "E0201 Expected List(Float) but got Float"],
    ["{fresh: [1]}", "E0201 Expected Text but got Int"],
    [`{time: ${TIME}.plus(1).minutes}`, "E0108"],
  ])("is read by its type in %s", (given, problem) => {
    expect(messagesOf(given)).toEqual([expect.stringContaining(problem)]);
  });

  it("says how the time is given where it is written as `now`", () => {
    expect(messagesOf(`{now: ${TIME}}`)).toEqual([
      "E0713 `given` must be a record, `{<section>: …}`; the time is given as `time`",
    ]);
  });
});
