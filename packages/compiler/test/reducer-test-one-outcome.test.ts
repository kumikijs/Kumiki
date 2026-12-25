import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";

/** `inc` panics; so does `failed`, after `save` has written `count` and emitted a toast. */
const program = (test: string) => `slot count : Int = 0
effect persist cap=storage.write in=Int out=Result(Unit, Text)
    map-request={key: "count", value: $1}
reducer inc on=ui.click(B) do= panic("overflow")
reducer save on=ui.click(S) do=
    count := count + 1
    emit persist(count)
    emit toast({kind: "info", text: "saving"})
reducer failed on=persist.err($e, _) do= panic("disk " + $e)
tile B = button(text="+") {id: "inc"}
tile S = button(text="save") {id: "save"}
tile App = column(B, S, text(count.show))
app A
    caps   = [storage.write, notification.show]
    routes = {"/" -> App, "/404" -> App}
    init   = []
test t =
${test}
`;

const incExpects = (expected: string) =>
  program(`    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: B}}
        expect = ${expected}`);

const saveExpects = (expected: string) =>
  program(`    reducer-test save
        given  = {event: {type: ui.click, target: S}, mocks: {persist: err("full")}}
        expect = ${expected}`);

/** E0717 at the key of `section`, whose text runs to the end of the source line. */
const conflictAt = (section: string, text: string) => ({
  code: "E0717",
  message:
    `\`${section}\` has nothing to compare beside \`panic\` without \`given.mocks\`, since a reducer that panics commits nothing: ` +
    `remove \`${section}\`, or remove \`panic\` to expect the state of a run that does not panic`,
  text,
});

describe("a reducer-test expects a panic or a state", () => {
  it.each([
    ["a panic", '{panic: "overflow"}'],
    ["a state", "{slots: {count: 1}, effects: []}"],
    ["slots alone", "{slots: {count: 1}}"],
    ["effects alone", "{effects: []}"],
    ["effects before slots", "{effects: [], slots: {count: 1}}"],
    ["nothing", "{}"],
  ])("accepts %s", (_, expected) => {
    expect(pointedErrorsOf(incExpects(expected))).toEqual([]);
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
    expect(pointedErrorsOf(incExpects(expected))).toEqual(errors);
  });

  it.each([
    '{panic: "disk full", slots: {count: 1}, effects: [toast]}',
    '{slots: {count: 1}, panic: "disk full"}',
    '{effects: [toast], panic: "disk full"}',
  ])("accepts %s under mocks, where earlier reducers have left a state", (expected) => {
    expect(pointedErrorsOf(saveExpects(expected))).toEqual([]);
  });

  it("holds that state to the slots' types", () => {
    expect(
      pointedErrorsOf(saveExpects('{panic: "disk full", slots: {count: "1"}}')).map((e) => e.code),
    ).toEqual(["E0201"]);
  });

  it("still checks what the section holds, which removing the panic keeps", () => {
    expect(
      pointedErrorsOf(incExpects('{panic: "overflow", slots: {coutn: 99}}')).map((e) => e.code),
    ).toEqual(["E0717", "E0103"]);
  });
});
