import { describe, expect, it } from "vitest";
import { apartMessage, codesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { GIVEN, property, reducerTest } from "./helpers/test-layer.ts";

// `withTest`'s program declares `count : Int` and `label : Text`; the runtime adds `route`.
const N = "{n: Int where between(1, 5)}";
const SEEDED = "{slots: {count: n}, event: {type: ui.click, target: B}}";
const invariant = (body: string) => property(N, SEEDED, body);
const ROUTE = `{path: "/", pattern: "/", params: {}, query: {}, hash: None}`;
const TABLE = (count: string, more = "") =>
  `{slots: {count: ${count}, label: "", route: ${ROUTE}${more}}}`;

const WHY =
  'a chained ".run-reducer" starts from its receiver, which has to be a whole state as "run-reducer" answers it';
const notAState = (got: string) => `Expected {slots: {…}} but got ${got}: ${WHY}`;
const notTheTable = (got: string) =>
  `Expected {slots: {…}} with exactly the declared slots and "route" but got a table that ${got}: ${WHY}`;

/** `n + 1 == <receiver>.run-reducer(inc).slots.count`, the receiver away from the start. */
const stepFrom = (receiver: string) => `n + 1 == ${receiver}.run-reducer(inc).slots.count`;

describe("the receiver of a chained `.run-reducer` is a whole state", () => {
  it.each([
    ["an Int", stepFrom("n"), "n.run", notAState("Int")],
    ["a Text", stepFrom(`"x"`), `"x".run`, notAState("Text")],
    ["a record with no slots", stepFrom("{count: n}"), "{count: n}.run", notAState("{count: Int}")],
    ["`{}`", stepFrom("{}"), "{}.run", notAState("{}")],
    [
      "the slots of a step, not the step",
      stepFrom("run-reducer(inc).slots"),
      "run-reducer(inc).slots.run",
      notAState("{count: Int, label: Text, route: Route}"),
    ],
    ["a value a `let` binds", `let s = n in ${stepFrom("s")}`, "s.run", notAState("Int")],
    [
      "a value a `let` binds from branches that disagree",
      `let s = if n > 2 then run-reducer(inc) else n in ${stepFrom("s")}`,
      "n in",
      apartMessage("{slots: {count: Int, label: Text, route: Route}}", "Int", "branch"),
    ],
    [
      "a value a `let` binds whose type is not decided",
      `let s = {v: n}["v" + ""] in ${stepFrom("s")}`,
      "s.run",
      notAState("a value whose type cannot be decided"),
    ],
    [
      "the body of a `let` that is no step",
      stepFrom("(let s = n in s)"),
      "s).run",
      notAState("Int"),
    ],
    [
      "the branch of an `if` that is no step",
      stepFrom("(if n > 2 then run-reducer(inc) else n)"),
      "n).run",
      notAState("Int"),
    ],
    [
      "the arm of a `match` that is no step",
      stepFrom("(match Some(n) with | Some(_) -> run-reducer(inc) | None -> n)"),
      "n).run",
      notAState("Int"),
    ],
    ["the receiver of a receiver", stepFrom("n.run-reducer(inc)"), "n.run", notAState("Int")],
    [
      "`{slots: {}}`",
      stepFrom("{slots: {}}"),
      "{slots: {}}.run",
      notTheTable('leaves out "count", "label", "route"'),
    ],
    [
      "a table that names some of the slots",
      stepFrom("{slots: {count: n}}"),
      "{slots: {count: n}}.run",
      notTheTable('leaves out "label", "route"'),
    ],
    [
      "a table with a slot the program does not declare",
      stepFrom(TABLE("n", ", extra: 1")),
      "{slots: {count: n, label",
      notTheTable('also names "extra"'),
    ],
    [
      "a table that leaves one slot out and names another",
      stepFrom("{slots: {count: n, extra: 1}}"),
      "{slots: {count: n, extra",
      notTheTable('leaves out "label", "route" and also names "extra"'),
    ],
    [
      "a whole table with a value of the wrong type",
      stepFrom(TABLE(`"a"`)),
      `"a", label`,
      "Expected Int but got Text",
    ],
    [
      "a whole table with `{}` for an Int",
      stepFrom(TABLE("{}")),
      "{}, label",
      "Expected Int but got {}, an empty Map, Set or record",
    ],
  ])("refuses %s, where it is written", (_, body, at, message) => {
    expect(pointedErrorsOf(invariant(body))).toEqual([
      { code: "E0201", message, text: body.slice(body.indexOf(at)) },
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
      "a `let` whose body is a step",
      "(let k = n in run-reducer(inc)).run-reducer(inc).slots.count == n + 2",
    ],
    [
      "a step chosen by `if`",
      "(if n > 2 then run-reducer(inc) else run-reducer(tick)).run-reducer(inc).slots.count == n + 2",
    ],
    [
      "a step chosen by `match`",
      "(match Some(n) with | Some(_) -> run-reducer(inc) | None -> run-reducer(tick)).run-reducer(inc).slots.count == n + 2",
    ],
    ["a record of the whole state", `${TABLE("n")}.run-reducer(inc).slots.count == n + 1`],
    [
      "a record of the whole state whose `route` names some of its fields",
      `{slots: {count: n, label: "", route: {path: "/"}}}.run-reducer(inc).slots.count == n + 1`,
    ],
    [
      "a record whose `slots` are a step's",
      "{slots: run-reducer(inc).slots}.run-reducer(inc).slots.count == n + 2",
    ],
  ])("accepts %s", (_, body) => {
    expect(codesOf(invariant(body))).toEqual([]);
  });

  it("leaves an undefined receiver to its E0103 alone", () => {
    expect(codesOf(invariant(stepFrom("nope")))).toEqual(["E0103"]);
  });

  it("leaves a receiver of a type nothing resolves to that type's own error", () => {
    const src = `fn start() -> Nope = 1
${invariant(stepFrom("start()"))}`;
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

  it("takes a list literal for a Set slot in a record of the whole state, as `given.slots` does", () => {
    const src = `slot tags : Set(Int) = []
reducer add on=ui.click(B) do= tags := tags.add(3)
tile B = button(text="add", onClick=add)
tile App = column(B)
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test t =
    property-test
        for-all   = {n: Int where between(1, 5)}
        given     = {slots: {tags: [1, 2]}, event: {type: ui.click, target: B}}
        invariant = {slots: {tags: [1, 2], route: {path: "/"}}}.run-reducer(add).slots.tags.size == 3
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
