import { describe, expect, it } from "vitest";
import { codesOf, pointedDiagnosticsOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { GIVEN, reducerTest, withTest } from "./helpers/test-layer.ts";

const episode = (expected: string): string =>
  withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {${expected}}`);

const nothing = (message: string, text: string) => ({ code: "E0718", message, text });
const unlessTrue = (section: string, text: string) =>
  nothing(
    `\`${section}\` asserts nothing unless it is \`true\`: write \`${section}: true\`, or leave \`${section}\` out`,
    text,
  );

describe.each(["no-panics", "no-errors"])("an episode-test's %s", (section) => {
  it("accepts `true`", () => {
    expect(pointedErrorsOf(episode(`${section}: true`))).toEqual([]);
  });

  it.each(["false", "1 == 1", "count == 0"])("reports %s at the value", (value) => {
    expect(pointedErrorsOf(episode(`${section}: ${value}`))).toEqual([
      unlessTrue(section, `${value}}`),
    ]);
  });

  it("reports a value that also draws a warning", () => {
    const src = episode(`${section}: fmt("a", 1) == "b"`);
    expect(codesOf(src)).toContain("W0214");
    expect(pointedErrorsOf(src)).toEqual([unlessTrue(section, 'fmt("a", 1) == "b"}')]);
  });

  it.each([
    ["1", "Int"],
    ['"yes"', "Text"],
    ["{a: 1}", "{a: Int}"],
  ])("reports %s as no Bool, and nothing more", (value, type) => {
    expect(pointedErrorsOf(episode(`${section}: ${value}`))).toEqual([
      { code: "E0201", message: `Expected Bool but got ${type}`, text: `${value}}` },
    ]);
  });

  it("reports a value that is already an error once", () => {
    expect(pointedErrorsOf(episode(`${section}: nope`)).map((e) => e.code)).toEqual(["E0103"]);
  });
});

describe("a reducer-test's expect.panic", () => {
  it('reports `""`, which every message contains, at the text', () => {
    expect(pointedErrorsOf(reducerTest(GIVEN, '{panic: ""}'))).toEqual([
      nothing(
        '`panic: ""` passes on any panic, since every message contains the empty text: write a part of the message',
        '""}',
      ),
    ]);
  });

  it.each(['" "', "label", '"" + label'])("accepts %s, whose text is not known here", (value) => {
    expect(pointedErrorsOf(reducerTest(GIVEN, `{panic: ${value}}`))).toEqual([]);
  });
});

describe("an episode-test's expect", () => {
  const verifiesNothing = {
    code: "W0221",
    message:
      "This test verifies nothing: its `expect` compares no slot and asks for neither `no-panics` " +
      "nor `no-errors`, so it passes whatever the replayed episodes do — write " +
      "`slots-equal: from-log`, `no-panics: true` or `no-errors: true`",
  };

  it.each([
    ["", "{}"],
    ["slots-equal: {}", "{slots-equal: {}}"],
  ])("warns at one that compares nothing, {%s}", (expected, text) => {
    expect(pointedDiagnosticsOf(episode(expected))).toEqual([{ ...verifiesNothing, text }]);
  });

  it.each([
    "slots-equal: from-log",
    "slots-equal: {count: 1}",
    "no-panics: true",
    "no-errors: true",
    "slots-equal: {}, no-panics: true",
  ])("says nothing of {%s}", (expected) => {
    expect(pointedDiagnosticsOf(episode(expected))).toEqual([]);
  });

  it.each([
    ["no-panics: false", "E0718"],
    ["slot-equal: {}", "E0714"],
    ["slots-equal: 1", "E0713"],
  ])("leaves {%s} to its own error", (expected, code) => {
    expect(codesOf(episode(expected))).toEqual([code]);
  });
});
