import { describe, expect, it } from "vitest";
import { pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type Status = Idle | Busy
slot n : Int = 0
slot label : Text = ""
slot s : Status = Idle
slot rec : {a: Int} = {a: 0}
slot xs : List(Int) = []
slot o : Option(Int) = None
fn twice(x: Int) -> Int = x * 2
effect save cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "n", value: $1.show}
tile Amount in=Int = text($1.show)
tile B = button(text="x")
reducer saved on=save.ok(_, _) do= label := "saved"`;

/** `DEFS` plus `extra`, a reducer `r` that runs `body` when `B` is clicked, and an `App` of `B`. */
const program = ({ body = "n := 1", extra = "" } = {}): string =>
  withApp(`${DEFS}\n${extra}\nreducer r on=ui.click(B) do= ${body}\ntile App = column(B)`, {
    caps: "storage.write",
  });

const undefinedNope = 'E0116 Reference to undefined variant "Nope" — did you mean "None"?';

describe("a tag no union declares, written where a type that is no union is declared", () => {
  it.each([
    ["a slot's initial value", { extra: "slot m : Int = Nope" }],
    ["an assignment to a slot", { body: "n := Nope" }],
    ["a fn's argument", { body: "n := twice(Nope)" }],
    ["a fn's result", { extra: "fn f() -> Int = Nope" }],
    ["a record field", { body: "rec := {a: Nope}" }],
    ["a list item", { body: "xs := [Nope]" }],
    ["an Option's payload", { body: "o := Some(Nope)" }],
    ["an emit argument", { body: "emit save(Nope)" }],
    ["a tile's input", { extra: "tile Shown = column(Amount(Nope))" }],
    ["a branch of an if", { body: "n := if s == Idle then 1 else Nope" }],
    [
      "a test's slot value",
      {
        extra: `test t =
    reducer-test r
        given  = {slots: {label: Nope}, event: {type: ui.click, target: B}}
        expect = {slots: {label: ""}, effects: []}`,
      },
    ],
    [
      "a test mock's outcome",
      {
        body: "emit save(1)",
        extra: `test t =
    reducer-test r
        given  = {slots: {label: ""}, event: {type: ui.click, target: B}, mocks: {save: err(Nope)}}
        expect = {slots: {label: ""}, effects: []}`,
      },
    ],
  ])("is the undefined variant with its suggestion in %s", (_where, at) => {
    expect(summariesOf(program(at))).toEqual([undefinedNope]);
  });

  it("is reported at the tag", () => {
    expect(pointedErrorsOf(program({ body: "n := Nope" }))).toEqual([
      { code: "E0116", message: undefinedNope.slice("E0116 ".length), text: "Nope" },
    ]);
  });

  it.each([
    ["the tag", "Nope"],
    ["a tile's name, which is no tag", "B"],
  ])("is the report an untyped position gives %s", (_what, name) => {
    const typed = summariesOf(program({ body: `n := ${name}` }));
    expect(typed).toEqual(summariesOf(program({ body: `if ${name} == None then n := 1` })));
    expect(typed).toEqual([
      expect.stringMatching(`^E0116 Reference to undefined variant "${name}"`),
    ]);
  });

  it("is reported once, and its payload is still checked", () => {
    expect(summariesOf(program({ body: "n := Nope(Idel)" }))).toEqual([
      undefinedNope,
      'E0116 Reference to undefined variant "Idel" — did you mean "Idle"?',
    ]);
  });
});

describe("a tag a union declares keeps the report its declared type gives it", () => {
  it.each([
    ["a type that is no union", "n := Idle", 'E0201 Expected Int but got variant "Idle"'],
    [
      "an emit argument of a type that is no union",
      "emit save(Busy)",
      'E0202 Expected Int but got variant "Busy"',
    ],
    ["a union lacking it", "s := None", 'E0216 Variant "None" is not a member of type "Status"'],
  ])("where %s is declared", (_where, body, message) => {
    expect(summariesOf(program({ body }))).toEqual([message]);
  });
});

describe("a tag no union declares, written where a union is declared", () => {
  it.each([
    ["the program's union", "s := Idel", 'E0216 Variant "Idel" is not a member of type "Status"'],
    ["an Option", "o := Nne", 'E0216 Variant "Nne" is not a member of type "Option(Int)"'],
  ])("is reported against %s, which names the tags the position takes", (_w, body, message) => {
    expect(summariesOf(program({ body }))).toEqual([message]);
  });
});
