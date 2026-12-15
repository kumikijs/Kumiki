import { describe, expect, it } from "vitest";
import { locatedSummariesOf, summariesOf } from "./helpers/diagnostics.ts";

const program = (expected: string) => `type P = {x: Int}
slot n      : Int = 0
slot pick   : Text = ""
slot xs     : List(Int) = []
slot pair   : Tuple(Int, Text) = (0, "")
slot rec    : {a: Int, b: Text} = {a: 0, b: ""}
slot tags   : Set(Text) = {}
slot ps     : Set(P) = {}
slot byName : Map(Text, Int) = {}
slot maybe  : Option(Int) = None
effect persist cap=storage.write in=List(Int) out=Result(Unit, Text)
    map-request={key: "xs", value: $1}
fn twice(x: Int) -> Int = x * 2
reducer go on=ui.click(Go) do=
    xs := [1, 2]
    n := 5
    emit persist(xs)
tile Go  = button(text="go") {id: "go"}
tile App = column(Go, text(n.show))
app P
    caps   = [storage.write, notification.show]
    routes = {"/" -> App, "/404" -> App}
    init   = []

test t =
    reducer-test go
        given  = {slots: {n: 0}, event: {type: ui.click, target: Go}}
        expect = ${expected}
`;

const expecting = (slots: string, effects = "persist"): string =>
  program(`{slots: {${slots}}, effects: [${effects}]}`);

const partOfExpression = (w: string): string =>
  `E0109 Test wildcard "${w}" cannot be part of an expression: the expression is handed the wildcard itself, not the value it stands for`;

const insideKey = (w: string): string =>
  `E0109 Test wildcard "${w}" cannot stand inside a Set member or map key: the member or key is keyed by its whole value, so a wildcard there can only be the whole member or key`;

const asEffect = (w: string): string =>
  `E0109 Test wildcard "${w}" cannot stand for an expected effect: an expected effect is written by its name, and only its arguments can be wildcards`;

describe("a wildcard in a reducer-test `expect` stands where the test compares a whole value", () => {
  it.each([
    ["a slot's value", "n: <slots.n>", "persist"],
    ["a List item", "xs: [<slots.n>, 2]", "persist"],
    ["a Tuple item", `pair: (<slots.n>, "a")`, "persist"],
    ["a record field", `rec: {a: <slots.n>, b: "b"}`, "persist"],
    ["a Set member", `tags: ["a", <slots.pick>]`, "persist"],
    ["a map key and value", "byName: {<slots.pick>: <slots.n>}", "persist"],
    ["a variant payload", "maybe: Some(<slots.n>)", "persist"],
    ["an effect argument", "n: 5", "persist(<slots.xs>)"],
    ["a field of an effect argument", "n: 5", `toast({kind: "info", text: <slots.pick>})`],
    [
      "any of those, as `<any-id>`",
      "n: <any-id>, xs: [<any-id>], byName: {<any-id>: 1}",
      "persist(<any-id>)",
    ],
  ])("accepts one as %s", (_where, slots, effects) => {
    expect(summariesOf(expecting(slots, effects))).toEqual([]);
  });

  it.each([
    ["an operand of an operator", "n: <slots.n> + 1", "persist", "<slots.n>"],
    ["the operand of a negation", "n: -<slots.n>", "persist", "<slots.n>"],
    ["the receiver of a member call", "pick: <slots.n>.show", "persist", "<slots.n>"],
    ["an argument of a member call", "xs: [1].push(<slots.n>)", "persist", "<slots.n>"],
    ["an argument of a call", "n: twice(<slots.n>)", "persist", "<slots.n>"],
    ["the base of a field read", "n: <slots.rec>.a", "persist", "<slots.rec>"],
    ["the base of an index", "n: <slots.xs>[0]", "persist", "<slots.xs>"],
    ["an index", "n: [1, 2][<slots.n>]", "persist", "<slots.n>"],
    ["the `then` branch of an `if`", "n: if true then <slots.n> else 0", "persist", "<slots.n>"],
    ["the `else` branch of an `if`", "n: if false then 0 else <slots.n>", "persist", "<slots.n>"],
    ["the condition of an `if`", "n: if <any-id> then 5 else 0", "persist", "<any-id>"],
    ["the body of a `let`", "n: let y = 1 in <slots.n>", "persist", "<slots.n>"],
    ["the bound value of a `let`", "n: let y = <slots.n> in y", "persist", "<slots.n>"],
    [
      "an arm of a `match`",
      "n: (match Some(1) with | Some(v) -> <slots.n> | None -> 0)",
      "persist",
      "<slots.n>",
    ],
    ["an operand inside a Tuple item", `pair: (<slots.n> + 1, "a")`, "persist", "<slots.n>"],
    ["an operand inside a List item", "xs: [<slots.n> + 1]", "persist", "<slots.n>"],
    ["an operand inside a map value", `byName: {"a": <slots.n> + 1}`, "persist", "<slots.n>"],
    ["an operand inside a variant payload", "maybe: Some(<slots.n> + 1)", "persist", "<slots.n>"],
    ["a receiver inside an effect argument", "n: 5", "persist(<slots.xs>.push(1))", "<slots.xs>"],
    [
      "a receiver inside a later effect's argument",
      "n: 5",
      "persist, persist(<slots.xs>.push(1))",
      "<slots.xs>",
    ],
    ["an operand standing as an expected effect", "n: 5", "<slots.n> + 1", "<slots.n>"],
    ["`<any-id>` as an operand", "n: <any-id> + 1", "persist", "<any-id>"],
  ])("reports one as %s (E0109)", (_where, slots, effects, w) => {
    expect(summariesOf(expecting(slots, effects))).toEqual([partOfExpression(w)]);
  });

  it("reports it at the wildcard", () => {
    expect(locatedSummariesOf(expecting("n: twice(<slots.n>)"))).toEqual([
      `E0109 28:36 ${partOfExpression("<slots.n>").slice("E0109 ".length)}`,
    ]);
  });

  it("reports each wildcard an expression is handed", () => {
    expect(summariesOf(expecting("n: <slots.n> + <any-id>"))).toEqual([
      partOfExpression("<slots.n>"),
      partOfExpression("<any-id>"),
    ]);
  });
});

describe("a wildcard where the test compares no value", () => {
  it.each([
    [
      "the expected panic",
      "{panic: <any-id>}",
      'E0109 Test wildcard "<any-id>" cannot stand for the expected panic: the test looks for that text in the panic\'s message, and a wildcard is no text, so it never matches',
    ],
    [
      "the expected panic, as `<slots.X>`",
      "{panic: <slots.pick>}",
      'E0109 Test wildcard "<slots.pick>" cannot stand for the expected panic: the test looks for that text in the panic\'s message, and a wildcard is no text, so it never matches',
    ],
    ["an expected effect", "{slots: {n: 5}, effects: [<any-id>]}", asEffect("<any-id>")],
    [
      "an expected effect, as `<slots.X>`",
      "{slots: {n: 5}, effects: [<slots.xs>]}",
      asEffect("<slots.xs>"),
    ],
  ])("reports one as %s (E0109)", (_where, expected, summary) => {
    expect(summariesOf(program(expected))).toEqual([summary]);
  });

  it("reports one that is part of an expression in the expected panic as part of one", () => {
    expect(summariesOf(program(`{panic: "bad " + <slots.pick>}`))).toEqual([
      partOfExpression("<slots.pick>"),
    ]);
  });
});

describe("a wildcard reported E0109 draws no type error of its own", () => {
  it.each([
    ["an operand of another type", "n: <slots.pick> + 1", partOfExpression("<slots.pick>")],
    ["a field inside a Set member", "ps: [{x: <slots.pick>}]", insideKey("<slots.pick>")],
    [
      "a field inside a Set member written after a slot's wildcard",
      "n: <slots.n>, ps: [{x: <slots.pick>}]",
      insideKey("<slots.pick>"),
    ],
  ])("reports %s as E0109 alone", (_where, slots, summary) => {
    expect(summariesOf(expecting(slots))).toEqual([summary]);
  });
});
