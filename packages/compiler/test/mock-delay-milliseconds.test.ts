import { describe, expect, it } from "vitest";
import { pointedCodesOf, summariesOf } from "./helpers/diagnostics.ts";
import { withTest } from "./helpers/test-layer.ts";

const reducerTest = (mock: string) =>
  withTest(`    reducer-test save
        given  = {slots: {count: 0}, event: {type: ui.click, target: S}, mocks: {persist: ${mock}}}
        expect = {slots: {count: 0}, effects: []}`);

const episodeTest = (mock: string) =>
  withTest(`    episode-test
        load   = "x.jsonl"
        mocks  = {persist: ${mock}}
        expect = {slots-equal: from-log}`);

const count = (got: number) =>
  `E0213 Mock "delay" for "persist" expects 2 argument(s) but got ${got}`;

describe("a reducer-test's delay holds its milliseconds to Int", () => {
  it.each([
    [`delay("x", ok(()))`, "E0201 Expected Int but got Text"],
    ["delay(true, ok(()))", "E0201 Expected Int but got Bool"],
    ["delay(1.5, ok(()))", "E0201 Expected Int but got Float"],
    ["delay(label, ok(()))", "E0201 Expected Int but got Text"],
    ["delay(count.show, ok(()))", "E0201 Expected Int but got Text"],
    [`delay("x", err("no"))`, "E0201 Expected Int but got Text"],
  ])("%s is E0201", (mock, message) => {
    expect(summariesOf(reducerTest(mock))).toEqual([message]);
  });

  it.each([
    "delay(10, ok(()))",
    "delay(0, ok(()))",
    "delay(-5, ok(()))",
    "delay(count, ok(()))",
    "delay(count * 2, ok(()))",
    "delay(double(count), ok(()))",
    "delay(if count > 0 then 10 else 20, ok(()))",
    `delay(10, err("no"))`,
  ])("%s passes check", (mock) => {
    expect(summariesOf(reducerTest(mock))).toEqual([]);
  });

  it("reports the milliseconds where they are written", () => {
    expect(pointedCodesOf(reducerTest(`delay("x", ok(()))`))).toEqual([
      { code: "E0201", text: `"x", ok(()))}}` },
    ]);
  });

  it("reports milliseconds and a payload that are both of the wrong type", () => {
    expect(summariesOf(reducerTest(`delay("x", ok(5))`))).toEqual([
      "E0201 Expected Unit but got Int",
      "E0201 Expected Int but got Text",
    ]);
  });

  it("holds the milliseconds to Int when the second argument is no outcome", () => {
    expect(summariesOf(reducerTest(`delay("x", 7)`))).toEqual([
      "E0201 Expected Int but got Text",
      'E0713 Mock for "persist" must be `ok(...)`, `err(...)`, or `delay(ms, ok(...)|err(...))`',
    ]);
  });

  it.each([
    [`delay("x")`, count(1)],
    [`delay("x", ok(()), 7)`, count(3)],
  ])("leaves %s to its argument count alone", (mock, message) => {
    expect(summariesOf(reducerTest(mock))).toEqual([message]);
  });
});

describe("an episode-test's delay", () => {
  it("is a form it has no place for, whatever its milliseconds are", () => {
    expect(summariesOf(episodeTest(`delay("x", ok(()))`))).toEqual([
      'E0712 Mock for "persist" must be `from-log`, `ignore`, `ok(...)`, or `err(...)`',
    ]);
  });
});
