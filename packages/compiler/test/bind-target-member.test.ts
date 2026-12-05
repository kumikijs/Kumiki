import { describe, expect, it } from "vitest";
import { builtSummariesOf, codesOf, pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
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
    ["a member after a member", "title.upper.upper", ".upper"],
    ["a member after a call", "title.upper().upper", ".upper()"],
  ])("is reported once, at the first step that names no place: %s", (_label, target, first) => {
    const errs = pointedErrorsOf(bound(`input(bind=${target})`));
    expect(errs.map((e) => e.code)).toEqual(["E0602"]);
    expect(errs[0]?.message).toContain(`"${first}`);
  });

  it.each([
    ["a field", "input(bind=rec.title)"],
    ["a record field named like a member", `input(bind=len.length, type="number")`],
    ["the unwrap step", "input(bind=draft.get.title)"],
  ])("leaves a step that names a place alone: %s", (_label, control) => {
    expect(codesOf(bound(control))).toEqual([]);
  });

  it("leaves a name the receiver lacks to the read's E0108", () => {
    expect(codesOf(bound("input(bind=count.frist)"))).toEqual(["E0108"]);
  });
});
