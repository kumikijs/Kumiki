import { readFileSync } from "node:fs";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { checkSource, pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { respelled, withReducer } from "./helpers/programs.ts";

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
reducer saved on=save.ok(_, _) do= label := "saved"`;

/** `DEFS` plus `extra`, a reducer `r` that runs `body` when the button `B` is clicked, and an app. */
const program = ({ body = "n := 1", extra = "" } = {}): string =>
  withReducer(`${DEFS}\n${extra}`, body, { caps: "storage.write" });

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
    ["the tag", "Nope", undefinedNope],
    // A tile's name is spelled right, so no tag close to it is suggested.
    ["a tile's name, which is no tag", "B", 'E0116 Reference to undefined variant "B"'],
  ])("is the report an untyped position gives %s", (_what, name, message) => {
    const typed = summariesOf(program({ body: `n := ${name}` }));
    expect(typed).toEqual(summariesOf(program({ body: `if ${name} == None then n := 1` })));
    expect(typed).toEqual([message]);
  });

  it.each([
    ["an assignment to an Int slot", "n := Nope", "Int"],
    ["a Text slot", "label := Nope", "Text"],
    ["an Option's payload", "o := Some(Nope)", "Int"],
    ["a record field", "rec := {a: Nope}", "Int"],
    ["an emit argument", "emit save(Nope)", "Int"],
  ])("carries the type declared there, which no tag fits, in %s", (_where, body, type) => {
    expect(checkSource(program({ body })).map((e) => [e.code, e.untaggedType])).toEqual([
      ["E0116", type],
    ]);
  });

  it("carries no type where none is declared", () => {
    const [report] = checkSource(program({ body: "if Nope == None then n := 1" }));
    expect(report).toMatchObject({ code: "E0116" });
    expect(report).not.toHaveProperty("untaggedType");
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

const EXAMPLE = readFileSync(regression("undefined-tag-where-a-type-is-declared"), "utf8");

describe("the undefined tag where a type is declared example", () => {
  it("checks", () => {
    expect(summariesOf(EXAMPLE)).toEqual([]);
  });

  it.each([
    ["count := count + 1", "count := Nope", [undefinedNope]],
    ["count := count + 1", "if Nope == None then { count := 1 }", [undefinedNope]],
    ["last := Some(count)", "last := Some(Nope)", [undefinedNope]],
    ["count := count + 1", "count := Busy", ['E0201 Expected Int but got variant "Busy"']],
    ["status := Busy", "status := Bsy", ['E0216 Variant "Bsy" is not a member of type "Status"']],
  ])("respelled from `%s` to `%s`", (written, wrong, messages) => {
    expect(summariesOf(respelled(EXAMPLE, written, wrong))).toEqual(messages);
  });
});
