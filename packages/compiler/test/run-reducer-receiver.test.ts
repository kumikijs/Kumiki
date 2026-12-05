import { describe, expect, it } from "vitest";
import { codesOf, pointedErrorsOf, soleMessageOf } from "./helpers/diagnostics.ts";
import { GIVEN, property, reducerTest } from "./helpers/test-layer.ts";

// `withTest`'s program declares `count : Int` and `label : Text`; the runtime adds `route`.
const STATE = "{slots: {count: Int, label: Text, route: Route}}";
const N = "{n: Int where between(1, 5)}";
const SEEDED = "{slots: {count: n}, event: {type: ui.click, target: B}}";
const invariant = (body: string) => property(N, SEEDED, body);
const ROUTE = `{path: "/", pattern: "/", params: {}, query: {}, hash: None}`;

describe("the receiver of a chained `.run-reducer` is the state a step answers", () => {
  it.each([
    ["an Int", "n", "Int"],
    ["a Text", `"x"`, "Text"],
    ["a record with no slots", "{count: n}", "{count: Int}"],
    ["a slot value of the wrong type", `{slots: {count: "a"}}`, "{slots: {count: Text}}"],
    ["a table that names some slots", "{slots: {count: n}}", "{slots: {count: Int}}"],
    [
      "the slots of a step, not the step",
      "run-reducer(inc).slots",
      "{count: Int, label: Text, route: Route}",
    ],
  ])("refuses %s, at the receiver", (_, receiver, actual) => {
    const src = invariant(`${receiver}.run-reducer(inc).slots.count == n + 1`);
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0201",
        message: `Expected ${STATE} but got ${actual}: a chained ".run-reducer" starts from the state the step before it answers`,
        text: `${receiver}.run-reducer(inc).slots.count == n + 1`,
      },
    ]);
  });

  it.each([
    ["a step", "run-reducer(inc).run-reducer(inc).slots.count == n + 2"],
    ["a chain of steps", "run-reducer(inc).run-reducer(inc).run-reducer(inc).slots.count == n + 3"],
    [
      "a step bound by `let`",
      "let s = run-reducer(inc) in s.run-reducer(inc).slots.count == n + 2",
    ],
    [
      "a step chosen by `if`",
      "(if n > 2 then run-reducer(inc) else run-reducer(tick)).run-reducer(inc).slots.count == n + 2",
    ],
    [
      "a record of the whole state",
      `{slots: {count: n, label: "", route: ${ROUTE}}}.run-reducer(inc).slots.count == n + 1`,
    ],
  ])("accepts %s", (_, body) => {
    expect(codesOf(invariant(body))).toEqual([]);
  });

  it("checks a receiver inside a receiver", () => {
    const src = invariant("n.run-reducer(inc).run-reducer(inc).slots.count == n + 2");
    expect(soleMessageOf("E0201", src)).toBe(
      `Expected ${STATE} but got Int: a chained ".run-reducer" starts from the state the step before it answers`,
    );
  });

  it("reports a receiver that is already wrong by its own code alone", () => {
    expect(codesOf(invariant("nope.run-reducer(inc).slots.count == n + 1"))).toEqual(["E0103"]);
  });

  it("leaves a receiver of a type nothing resolves to that type's own error", () => {
    const src = `fn start() -> Nope = 1
${invariant("start().run-reducer(inc).slots.count == n + 1")}`;
    expect(codesOf(src)).toEqual(["E0117"]);
  });

  it("lets an Int stand for a Float slot in a record of the whole state", () => {
    const src = `slot ratio : Float = 0.0
reducer half on=ui.click(B) do= ratio := ratio / 2.0
tile B = button(text="half", onClick=half)
tile App = column(B)
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test t =
    property-test
        for-all   = {n: Int where between(1, 5)}
        given     = {slots: {ratio: 1.0}, event: {type: ui.click, target: B}}
        invariant = {slots: {ratio: n, route: ${ROUTE}}}.run-reducer(half).slots.ratio > 0.0
`;
    expect(codesOf(src)).toEqual([]);
  });

  it("leaves a `.run-reducer` outside an invariant to its position error", () => {
    const src = reducerTest(
      GIVEN,
      `{slots: {count: "x".run-reducer(inc).slots.count}, effects: []}`,
    );
    expect(codesOf(src)).toEqual(["E0116"]);
  });
});
