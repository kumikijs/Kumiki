import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { GIVEN, reducerTest } from "./helpers/test-layer.ts";

/** E0717 at the key of `section`, whose text runs to the end of the source line. */
const conflictAt = (section: string, text: string) => ({
  code: "E0717",
  message:
    `\`${section}\` is not compared in an \`expect\` with \`panic\`, which passes on the panic's message alone: ` +
    `remove \`${section}\`, or remove \`panic\` to expect the state the reducer leaves`,
  text,
});

describe("a reducer-test expects a panic or a state", () => {
  it.each([
    ["a panic", '{panic: "overflow"}'],
    ["a state", "{slots: {count: 1}, effects: []}"],
    ["slots alone", "{slots: {count: 1}}"],
    ["effects alone", "{effects: []}"],
  ])("accepts %s", (_, expected) => {
    expect(pointedErrorsOf(reducerTest(GIVEN, expected))).toEqual([]);
  });

  it.each([
    [
      "slots after a panic",
      '{panic: "overflow", slots: {count: 99}}',
      [conflictAt("slots", "slots: {count: 99}}")],
    ],
    [
      "effects before a panic",
      '{effects: [persist(1)], panic: "overflow"}',
      [conflictAt("effects", 'effects: [persist(1)], panic: "overflow"}')],
    ],
    [
      "both",
      '{panic: "overflow", slots: {count: 99}, effects: []}',
      [
        conflictAt("slots", "slots: {count: 99}, effects: []}"),
        conflictAt("effects", "effects: []}"),
      ],
    ],
  ])("reports %s, at each key", (_, expected, errors) => {
    expect(pointedErrorsOf(reducerTest(GIVEN, expected))).toEqual(errors);
  });

  it("reports it where the test mocks an effect, too", () => {
    const given = '{event: {type: ui.click, target: S}, mocks: {persist: err("full")}}';
    const src = reducerTest(given, '{panic: "full", slots: {count: 0}}').replace(
      "reducer-test inc",
      "reducer-test save",
    );
    expect(pointedErrorsOf(src)).toEqual([conflictAt("slots", "slots: {count: 0}}")]);
  });

  it("still checks what the section holds, which removing the panic keeps", () => {
    expect(
      pointedErrorsOf(reducerTest(GIVEN, '{panic: "overflow", slots: {coutn: 99}}')).map(
        (e) => e.code,
      ),
    ).toEqual(["E0717", "E0103"]);
  });
});
