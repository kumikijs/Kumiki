import { describe, expect, it } from "vitest";
import { codesOf, locatedSummariesOf, summariesOf } from "./helpers/diagnostics.ts";
import { withTest } from "./helpers/test-layer.ts";

const program = (given: string, expected: string) => `type Id    = nominal Text
type Other = nominal Text
slot n      : Int = 0
slot f      : Float = 0.0
slot pick   : Text = ""
slot xs     : List(Int) = []
slot tags   : Set(Text) = {}
slot byName : Map(Text, Int) = {}
slot maybe  : Option(Int) = None
slot id     : Id = "i"
slot other  : Other = "o"
effect persist cap=storage.write in=List(Int) out=Result(Unit, Text)
    map-request={key: "xs", value: $1}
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
        given  = ${given}
        expect = ${expected}
`;

const GIVEN = "{slots: {n: 0}, event: {type: ui.click, target: Go}}";

const expecting = (slots: string, effects: string): string =>
  program(GIVEN, `{slots: {${slots}}, effects: [${effects}]}`);

describe("a `<slots.X>` in a reducer-test `expect` is a value of slot X's type", () => {
  it.each([
    ["an `expect.effects` argument", "n: 5", "persist(<slots.n>)", "List(Int)", "Int"],
    ["an `expect.slots` value", "n: <slots.xs>", "persist", "Int", "List(Int)"],
    ["a Float slot's value where an Int is expected", "n: <slots.f>", "persist", "Int", "Float"],
    ["a List item", "xs: [1, <slots.pick>]", "persist", "Int", "Text"],
    ["a Set member", "tags: [<slots.n>]", "persist", "Text", "Int"],
    ["a map key", "byName: {<slots.n>: 1}", "persist", "Text", "Int"],
    ["a map value", `byName: {"a": <slots.pick>}`, "persist", "Int", "Text"],
    ["a variant payload", "maybe: Some(<slots.pick>)", "persist", "Int", "Text"],
    [
      "a record field of an effect argument",
      "n: 5",
      `toast({kind: "info", text: <slots.n>})`,
      "Text",
      "Int",
    ],
    ["the runtime's `route` slot", "n: 5", "persist(<slots.route>)", "List(Int)", "Route"],
    ["another nominal type's slot", "other: <slots.id>", "persist", "Other", "Id"],
    [
      "a field of an expected `route`",
      "route: {path: <slots.n>, pattern: <any-id>, params: <any-id>, query: <any-id>, hash: <any-id>}",
      "persist",
      "Text",
      "Int",
    ],
  ])("reports one of another type as %s (E0201)", (_where, slots, effects, wanted, got) => {
    expect(summariesOf(expecting(slots, effects))).toEqual([
      `E0201 Expected ${wanted} but got ${got}`,
    ]);
  });

  it("reports it at the wildcard", () => {
    expect(locatedSummariesOf(expecting("n: 5", "persist(<slots.n>)"))).toEqual([
      "E0201 28:52 Expected List(Int) but got Int",
    ]);
  });

  it.each([
    ["an `expect.effects` argument", "n: 5", "persist(<slots.xs>)"],
    ["an `expect.slots` value", "n: <slots.n>", "persist"],
    ["an Int slot's value where a Float is expected", "f: <slots.n>", "persist"],
    ["a List item", "xs: [<slots.n>, 2]", "persist"],
    ["a Set member", `tags: ["a", <slots.pick>]`, "persist"],
    ["a map key and value", "byName: {<slots.pick>: <slots.n>}", "persist"],
    ["a variant payload", "maybe: Some(<slots.n>)", "persist"],
    ["a record field of an effect argument", "n: 5", `toast({kind: "info", text: <slots.pick>})`],
  ])("accepts one of the expected type as %s", (_where, slots, effects) => {
    expect(summariesOf(expecting(slots, effects))).toEqual([]);
  });

  it.each([
    ["an `expect.effects` argument", "n: 5", "persist(<any-id>)"],
    ["an `expect.slots` value", "n: <any-id>, xs: <any-id>", "persist"],
    ["a List item", "xs: [<any-id>]", "persist"],
    ["a map key", "byName: {<any-id>: 1}", "persist"],
  ])("leaves `<any-id>` unchecked as %s, since it matches any value", (_where, slots, effects) => {
    expect(summariesOf(expecting(slots, effects))).toEqual([]);
  });
});

describe("a `<slots.X>` naming no slot, or outside a reducer-test `expect`, draws that error alone", () => {
  it("reports one naming no slot as E0103", () => {
    expect(summariesOf(expecting("n: <slots.nope>", "persist"))).toEqual([
      `E0103 Reference to undefined slot "nope" in <slots.nope>`,
    ]);
  });

  it("reports one in a reducer-test `given` as E0109", () => {
    const src = program(
      "{slots: {n: <slots.xs>}, event: {type: ui.click, target: Go}}",
      "{slots: {n: 5}, effects: [persist]}",
    );
    expect(codesOf(src)).toEqual(["E0109"]);
  });

  it("reports one in an episode-test's `slots-equal` as E0109", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {count: <slots.label>}, no-panics: true}`);
    expect(codesOf(src)).toEqual(["E0109"]);
  });
});
