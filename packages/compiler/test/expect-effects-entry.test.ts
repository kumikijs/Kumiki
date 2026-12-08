import { codegen, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import {
  builtSummariesOf,
  locatedSummariesOf,
  nullValueMessage,
  summariesOf,
} from "./helpers/diagnostics.ts";

const program = (effects: string) => `slot count : Int = 0
effect persist cap=storage.write in=Int out=Result(Unit, Text)
    map-request={key: "count", value: $1}
effect Audit cap=storage.write in=Int out=Result(Unit, Text)
    map-request={key: "audit", value: $1}
reducer save on=ui.click(Save) do=
    count := count + 1
    emit persist(count)
    emit Audit(count)
tile Save = button(text="save") {id: "save"}
tile App  = column(Save, text(count.show))
app P
    caps   = [storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []

test t =
    reducer-test save
        given  = {slots: {count: 0}, event: {type: ui.click, target: Save}}
        expect = {slots: {count: 1}, effects: [${effects}]}
`;

const NAMES_NO_EFFECT =
  "An `expect.effects` entry must name an effect, `<effect>` or `<effect>(…)`";

const NO_EFFECT_NAMED: readonly (readonly [string, string])[] = [
  ["a number", "5"],
  ["a text spelling an effect's name", `"persist"`],
  ["a record", "{effect: persist}"],
  ["a list", "[persist]"],
  ["an operator expression", "count + 1"],
  ["a member read", "persist.ok"],
  ["an `if`", "if true then persist else persist"],
];

describe("an `expect.effects` entry names an effect", () => {
  it.each(NO_EFFECT_NAMED)("refuses %s as E0713 alone", (_what, entry) => {
    expect(summariesOf(program(entry))).toEqual([`E0713 ${NAMES_NO_EFFECT}`]);
  });

  it("reports it at the entry, beside an entry that names one", () => {
    expect(locatedSummariesOf(program(`persist, "persist"`))).toEqual([
      `E0713 20:57 ${NAMES_NO_EFFECT}`,
    ]);
  });

  it.each([
    ["a bare name", "persist"],
    ["a call", "persist(1)"],
    ["a call with a wildcard argument", "persist(<slots.count>)"],
    ["a capitalised bare name", "Audit"],
    ["a capitalised call", "Audit(1)"],
    ["a capitalised call with a wildcard argument", "Audit(<any-id>)"],
    ["both, in emit order", "persist(1), Audit(1)"],
  ])("accepts %s", (_what, entry) => {
    expect(summariesOf(program(entry))).toEqual([]);
  });

  it.each([
    ["a lower-case name", "nope", "nope"],
    ["a lower-case call", "nope(1)", "nope"],
    ["a capitalised call", "Some(1)", "Some"],
    ["a capitalised name", "None", "None"],
  ])("reports %s that names no effect as E0104", (_what, entry, name) => {
    expect(summariesOf(program(entry))).toEqual([`E0104 Reference to undefined effect "${name}"`]);
  });

  it.each([
    ["a lower-case effect", "persist"],
    ["a capitalised effect", "Audit"],
  ])("holds the arguments of %s to its input", (_what, name) => {
    expect(summariesOf(program(`${name}("x")`))).toEqual(["E0201 Expected Int but got Text"]);
    expect(summariesOf(program(`${name}(1, 2)`))).toEqual([
      `E0213 Effect "${name}" expects 1 argument(s) but got 2`,
    ]);
    expect(summariesOf(program(`${name}()`))).toEqual([
      `E0213 Effect "${name}" expects 1 argument(s) but got 0`,
    ]);
  });

  it("reports a capitalised call with no arguments at the entry", () => {
    expect(locatedSummariesOf(program("persist, Audit()"))).toEqual([
      'E0213 20:57 Effect "Audit" expects 1 argument(s) but got 0',
    ]);
  });
});

describe("an entry that another rule already refuses", () => {
  it("reports `null` as E0235 alone", () => {
    expect(summariesOf(program("null"))).toEqual([`E0235 ${nullValueMessage}`]);
  });

  it("reports a whole-entry wildcard as E0109 alone", () => {
    expect(summariesOf(program("<slots.count>"))).toEqual([
      'E0109 Test wildcard "<slots.count>" cannot stand for an expected effect: an expected effect is written by its name, and only its arguments can be wildcards',
    ]);
  });

  it("still reports a wildcard computed with inside an entry that names no effect", () => {
    expect(summariesOf(program("<slots.count> + 1"))).toEqual([
      `E0713 ${NAMES_NO_EFFECT}`,
      'E0109 Test wildcard "<slots.count>" cannot be computed with: it is matched against the value the run left, so an expression around it computes with the wildcard itself and the test can never pass',
    ]);
  });
});

describe("the build agrees with check about an entry that names no effect", () => {
  const lower = (src: string) => () =>
    codegen(parse(lex(src)), { runtimeSpecifier: "@kumikijs/runtime", includeTests: true });

  it.each(NO_EFFECT_NAMED)("refuses %s", (_what, entry) => {
    expect(builtSummariesOf(program(entry))).toEqual([`E0713 ${NAMES_NO_EFFECT}`]);
  });

  const unlowered: readonly (readonly [string, string])[] = [
    ...NO_EFFECT_NAMED,
    ["`null`", "null"],
    ["a wildcard", "<any-id>"],
  ];

  it.each(unlowered)("throws on %s for a caller that skips `check`", (_what, entry) => {
    expect(lower(program(entry))).toThrow(`E0713 ${NAMES_NO_EFFECT}`);
  });

  it.each([
    ["a bare name", "persist"],
    ["a capitalised call", "Audit(1)"],
  ])("lowers %s", (_what, entry) => {
    expect(lower(program(entry))).not.toThrow();
  });
});
