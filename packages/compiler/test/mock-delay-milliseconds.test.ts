import { describe, expect, it } from "vitest";
import { nullValueMessage, pointedCodesOf, summariesOf } from "./helpers/diagnostics.ts";
import { mockAritySummary, mockPlaces } from "./helpers/mocks.ts";
import { withTest } from "./helpers/test-layer.ts";

const { inReducerTest, inEpisodeTest } = mockPlaces({
  program: withTest,
  effect: "persist",
  reducer: "save",
  target: "S",
  slots: "{count: 0}",
  expectSlots: "{count: 0}",
});

const arityMessage = (got: number): string => mockAritySummary("persist", "delay", 2, got);

// Diagnostics in the order the checker happens to walk them, which is not the source's.
const sortedSummariesOf = (src: string): string[] => summariesOf(src).sort();

describe("a reducer-test's delay holds its milliseconds to Int", () => {
  it.each([
    [`delay("x", ok(()))`, "E0201 Expected Int but got Text"],
    ["delay(true, ok(()))", "E0201 Expected Int but got Bool"],
    ["delay(1.5, ok(()))", "E0201 Expected Int but got Float"],
    ["delay(label, ok(()))", "E0201 Expected Int but got Text"],
    ["delay(count.show, ok(()))", "E0201 Expected Int but got Text"],
    [`delay("x", err("no"))`, "E0201 Expected Int but got Text"],
    ["delay(None, ok(()))", 'E0201 Expected Int but got variant "None"'],
  ])("%s is E0201", (mock, message) => {
    expect(summariesOf(inReducerTest(mock))).toEqual([message]);
  });

  it.each([
    "delay(10, ok(()))",
    "delay(0, ok(()))",
    "delay(-5, ok(()))",
    "delay(count, ok(()))",
    "delay(count * 2, ok(()))",
    "delay(double(count), ok(()))",
    "delay(if count > 0 then 10 else 20, ok(()))",
    "delay(Duration.s(2), ok(()))",
    `delay(10, err("no"))`,
  ])("%s passes check", (mock) => {
    expect(summariesOf(inReducerTest(mock))).toEqual([]);
  });

  it.each([
    ["delay(nope, ok(()))", 'E0103 Reference to undefined name "nope"'],
    ["delay(Nope, ok(()))", 'E0116 Reference to undefined variant "Nope" — did you mean "None"?'],
    ["delay(null, ok(()))", `E0235 ${nullValueMessage}`],
    [
      "delay(<any-id>, ok(()))",
      'E0109 Test wildcard "<any-id>" is only valid inside a reducer-test `expect`',
    ],
    [
      "delay(9007199254740993, ok(()))",
      "E0217 Int literal 9007199254740993 is outside the safe range -9007199254740991 through 9007199254740991 and was rounded to 9007199254740992",
    ],
  ])("reports %s once, under its own code", (mock, message) => {
    expect(summariesOf(inReducerTest(mock))).toEqual([message]);
  });

  it("reports the milliseconds where they are written", () => {
    expect(pointedCodesOf(inReducerTest(`delay("x", ok(()))`))).toEqual([
      { code: "E0201", text: `"x", ok(()))}}` },
    ]);
  });

  it("reports milliseconds and a payload that are both of the wrong type", () => {
    expect(sortedSummariesOf(inReducerTest(`delay("x", ok(5))`))).toEqual([
      "E0201 Expected Int but got Text",
      "E0201 Expected Unit but got Int",
    ]);
  });

  it("holds the milliseconds to Int when the second argument is no outcome", () => {
    expect(sortedSummariesOf(inReducerTest(`delay("x", 7)`))).toEqual([
      "E0201 Expected Int but got Text",
      'E0713 Mock for "persist" must be `ok(...)`, `err(...)`, or `delay(ms, ok(...)|err(...))`',
    ]);
  });

  it.each([
    [`delay("x")`, arityMessage(1)],
    [`delay("x", ok(()), 7)`, arityMessage(3)],
  ])("leaves %s to its argument count alone", (mock, message) => {
    expect(summariesOf(inReducerTest(mock))).toEqual([message]);
  });
});

describe("an episode-test's delay", () => {
  it("is a form it has no place for, whatever its milliseconds are", () => {
    expect(summariesOf(inEpisodeTest(`delay("x", ok(()))`))).toEqual([
      'E0712 Mock for "persist" must be `from-log`, `ignore`, `ok(...)`, or `err(...)`',
    ]);
  });
});
