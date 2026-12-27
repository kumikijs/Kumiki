import { describe, expect, it } from "vitest";
import {
  builtSummariesOf,
  checkSource,
  codesOf,
  pointedErrorsOf,
  summariesOf,
} from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const HEAD = `type U = A(Int) | Z
type R = {title: Text}
type L = {length: Int}
slot count : Int = 5
slot title : Text = "a"
slot rec : R = {title: "a"}
slot len : L = {length: 1}
slot m : Map(Text, Text) = {"k": "v"}
slot u : U = Z
slot draft : Option(R) = Some({title: "d"})
slot rows : List(R) = [{title: "a"}]
type MaybeR = Option(R)
slot ma : MaybeR = Some({title: "d"})
slot flag : Bool = false
tile B = button(text="b")
`;

const program = (defs: string) => withApp(`${HEAD}${defs}`);
const bound = (control: string) => program(`tile App = column(${control})`);
const written = (target: string, value: string) =>
  program(`reducer r on=ui.click(B) do= ${target} := ${value}
tile App = column(B)`);

describe("a member written as a step of a bind target", () => {
  it.each([
    ["a member of Int", "input", "count.show", `"7"`, `it is a member of "Int", not a field`],
    ["a member of Text", "textarea", "title.upper", `"X"`, `it is a member of "Text", not a field`],
    [
      "the member every value has, on a record",
      "input",
      "rec.show",
      `"x"`,
      `it is a member of "record", not a field`,
    ],
    [
      "`.get` on a receiver it does not unwrap",
      "input",
      `m.get`,
      `"x"`,
      `it is a member of "Map", not a field`,
    ],
    [
      "a member on a union",
      "input",
      "u.show",
      `"x"`,
      `"U" is a union, and a union has no fields — write it whole, as the variant it now holds`,
    ],
  ])("is E0602 at the target, as the step on the left of := is: %s", (_label, control, target, value, why) => {
    const field = target.slice(target.indexOf(".") + 1);
    const message = `Cannot bind through ".${field}": ${why}`;
    expect(pointedErrorsOf(bound(`${control}(bind=${target})`))).toEqual([
      { code: "E0602", message, text: `${target}))` },
    ]);
    expect(summariesOf(written(target, value))).toEqual([
      `E0602 ${message.replace("bind", "assign")}`,
    ]);
  });

  it("is refused by build, so the control is never lowered to write a field into the slot", () => {
    expect(builtSummariesOf(bound("input(bind=count.show)"))).toEqual([
      `E0602 Cannot bind through ".show": it is a member of "Int", not a field`,
    ]);
  });

  it("is reported on a bind written in the {…} block", () => {
    expect(codesOf(bound("input() {bind: count.show}"))).toEqual(["E0602"]);
  });

  it.each([
    ["after a field step", "rec.title.upper", "upper", `it is a member of "Text", not a field`],
    ["after a List index", "rows[0].show", "show", `it is a member of "record", not a field`],
    [
      "after an index and a field",
      "rows[0].title.upper",
      "upper",
      `it is a member of "Text", not a field`,
    ],
    [
      "after the unwrap step",
      "draft.get.title.upper",
      "upper",
      `it is a member of "Text", not a field`,
    ],
  ])("is E0602 past the steps that name a place: %s", (_label, target, member, why) => {
    const message = `Cannot bind through ".${member}": ${why}`;
    expect(pointedErrorsOf(bound(`input(bind=${target})`))).toEqual([
      { code: "E0602", message, text: `${target}))` },
    ]);
    expect(summariesOf(written(target, `"x"`))).toEqual([
      `E0602 ${message.replace("bind", "assign")}`,
    ]);
  });

  // A call does not parse on the left of :=, so that row is a bind target alone.
  it.each([
    ["a member after a member", "title.upper.lower", `through ".upper"`, true],
    ["a member after a call", "title.upper().upper", `through ".upper()"`, false],
    [
      "a member after an index into a record",
      `rec["title"].upper`,
      `through an index into "R"`,
      true,
    ],
    [
      "a call after an index into a record",
      `rec["title"].upper()`,
      `through an index into "R"`,
      false,
    ],
  ])("is reported once, at the first step that names no place: %s", (_label, target, first, lhs) => {
    const sources = [bound(`input(bind=${target})`), ...(lhs ? [written(target, `"x"`)] : [])];
    for (const errs of sources.map((src) => checkSource(src))) {
      expect(errs.map((e) => e.code)).toEqual(["E0602"]);
      expect(errs[0]?.message).toContain(first);
    }
  });

  it.each([
    [
      "a member that takes arguments, written without them",
      "input(bind=title.split)",
      "title.split",
      `Cannot bind through ".split": it is a member of "Text", not a field`,
    ],
    [
      "a member of a ticked control's Bool",
      "check(bind=flag.show)",
      "flag.show",
      `Cannot bind through ".show": it is a member of "Bool", not a field`,
    ],
  ])("stands alone at the target, which names no place to read or write: %s", (_label, control, target, message) => {
    expect(pointedErrorsOf(bound(control))).toEqual([
      { code: "E0602", message, text: `${target}))` },
    ]);
  });

  it.each([
    ["a field", "input(bind=rec.title)"],
    ["a record field named like a member", `input(bind=len.length, type="number")`],
    ["the unwrap step", "input(bind=draft.get.title)"],
    ["the unwrap step on an aliased Option", "input(bind=ma.get.title)"],
  ])("leaves a step that names a place alone: %s", (_label, control) => {
    expect(codesOf(bound(control))).toEqual([]);
  });

  // `.get` is a step on a union whose every variant is a tag of `Result`, and no member of one with
  // a variant that is not.
  it.each([
    ["Ok and Err", `type Outcome = Ok(Text) | Err(Text)\nslot o : Outcome = Err("e")\n`, []],
    [
      "Ok and another variant",
      `type Outcome = Ok(Text) | Fail\nslot o : Outcome = Fail\n`,
      ["E0108"],
    ],
  ])("judges `.get` on a union of %s as the left of := does", (_what, outcome, codes) => {
    expect(codesOf(program(`${outcome}tile App = column(input(bind=o.get))`))).toEqual(codes);
    expect(
      codesOf(program(`${outcome}reducer r on=ui.click(B) do= o.get := "x"\ntile App = column(B)`)),
    ).toEqual(codes);
  });

  it("leaves a name the receiver lacks to the read's E0108", () => {
    expect(codesOf(bound("input(bind=count.frist)"))).toEqual(["E0108"]);
  });
});
