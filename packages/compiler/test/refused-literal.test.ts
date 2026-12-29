import { describe, expect, it } from "vitest";
import { codesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const DEFS = `
type Row  = {email: Text where email, n: Int where between(1, 5)}
type Look = Pending | Found(Text where nonempty) | Pair(Int, Int where positive)
slot title : Text where nonempty               = ""
slot code  : Text where nonempty               = "x"
slot vol   : nominal Int where between(0, 11)  = 5
slot low   : Int where positive                = -1
slot form  : Row                               = {email: "", n: 0}
slot rows  : Map(Text where nonempty, Row)     = {}
slot list  : List(Row)                         = [{email: "", n: 1}]
slot tags  : Set(Text where nonempty)          = []
slot opt   : Option(Row)                       = Some({email: "", n: 1})
slot none  : Option(Text where email)          = None
slot res   : Result(Text, Int where positive)  = Err(0)
slot look  : Look                              = Found("")
slot pair  : Tuple(Text, Int where negative)   = ("a", 0)
fn blank() -> Row = {email: "", n: 0}
slot made  : Row                               = blank()
slot typed : Text                              = ""`;

/** Each E0247 of a reducer that runs `body`, as the text it points at up to the end of its line. */
const refused = (body: string): string[] =>
  pointedDiagnosticsOf(withReducer(DEFS, body)).map(({ code, text }) => `${code} ${text}`);

describe("a literal a slot's refinement refuses", () => {
  it.each([
    ["the whole slot", `vol := 50`, `50`],
    ["a slot whose default is another value", `code := ""`, `""`],
    ["a number beside the default", `low := -2`, `-2`],
    ["a field through its path", `form.n := 9`, `9`],
    ["a field of a record literal", `form := {email: "", n: 9}`, `9}`],
    ["a field given to copy", `form := form.copy(n = 9)`, `9)`],
    ["a value written under a key", `rows["a"] := {email: "", n: 1}`, `"", n: 1}`],
    [
      "the key an entry is written under",
      `rows[""] := {email: "a@b.co", n: 1}`,
      `""] := {email: "a@b.co", n: 1}`,
    ],
    ["a field of an entry", `rows["a"].n := 9`, `9`],
    ["a value inserted", `rows := rows.insert("a", {email: "x", n: 1})`, `"x", n: 1})`],
    [
      "a key inserted",
      `rows := rows.insert("", {email: "a@b.co", n: 1})`,
      `"", {email: "a@b.co", n: 1})`,
    ],
    ["the value of a map literal", `rows := {"a": {email: "x", n: 1}}`, `"x", n: 1}}`],
    ["what an update answers", `rows := rows.update("a", $1.copy(n = 0))`, `0))`],
    ["an element pushed", `list := list.push({email: "x", n: 1})`, `"x", n: 1})`],
    [
      "an element pushed before another",
      `list := list.push({email: "x", n: 1}).push({email: "a@b.co", n: 1})`,
      `"x", n: 1}).push({email: "a@b.co", n: 1})`,
    ],
    ["an element of a list literal", `list := [{email: "x", n: 1}]`, `"x", n: 1}]`],
    [
      "an element of a list added at the end",
      `list := list.concat([{email: "x", n: 1}])`,
      `"x", n: 1}])`,
    ],
    ["a member added", `tags := tags.add("")`, `"")`],
    ["an Option's payload", `none := Some("")`, `"")`],
    ["a field through an Option", `opt.get.n := 0`, `0`],
    ["a Result's other payload", `res := Err(-3)`, `-3)`],
    ["a variant's payload by its position", `look := Pair(0, 0)`, `0)`],
    ["a tuple's item", `pair := ("a", 1)`, `1)`],
    ["a branch of an if", `vol := if vol == 5 then 6 else 50`, `50`],
    ["an arm of a match", `code := match none with | Some(e) -> e | None -> ""`, `""`],
    ["the body of a let", `vol := let v = 1 in 50`, `50`],
  ])("is E0247 at the literal: %s", (_, body, at) => {
    expect(refused(body)).toEqual([`E0247 ${at}`]);
  });

  it.each([
    ["the default itself", `title := ""`],
    ["a negative default", `low := -1`],
    ["a record's fields at their defaults", `form := {email: "", n: 0}`],
    ["one field at its default beside one filled in", `form := {email: "", n: 3}`],
    ["a field through its path", `form.email := ""`],
    ["a field through an Option", `opt.get.email := ""`],
    ["a payload under the default's own tag", `look := Found("")`],
    ["a Result's payload", `res := Err(0)`],
    ["a tuple's item", `pair := ("b", 0)`],
    ["an element the default list starts with", `list := [{email: "", n: 1}]`],
  ])("is taken where the declared default holds it: %s", (_, body) => {
    expect(refused(body)).toEqual([]);
  });

  it.each([
    ["a value read from elsewhere", `code := typed`],
    ["a value computed", `vol := vol + 50`],
    ["a slot whose default a fn answers", `made.n := 0`],
    [
      "an entry replaced before the write is judged",
      `rows := rows.insert("a", {email: "", n: 1}).remove("a")`,
    ],
    ["a slot with no refinement", `typed := ""`],
  ])("is not reported for %s", (_, body) => {
    expect(refused(body)).toEqual([]);
  });

  it.each([
    ["tests another type", `positive`],
    ["has a pattern that does not compile", `regex("(")`],
  ])("is not reported again where the refinement %s", (_, refinement) => {
    expect(codesOf(withReducer(`slot n : Text where ${refinement} = "a"`, 'n := "b"'))).toEqual([
      "E0804",
    ]);
  });

  it("is not reported again where the literal has another type", () => {
    expect(codesOf(withReducer("slot n : Int where positive = 1", 'n := "b"'))).toEqual(["E0201"]);
  });
});

describe("the message of E0247", () => {
  const LEAD = (slot: string, value: string, by: string) =>
    `Slot "${slot}" cannot hold ${value} here (${by}), so this write discards all the reducer writes and emits. Write a value the refinement takes`;
  const TAIL = " (see docs/spec/forms.md)";

  it.each([
    [
      "the default a write may put back",
      `code := ""`,
      `${LEAD("code", '""', "nonempty")}, or put back "x", which the slot's declared default holds here${TAIL}`,
    ],
    [
      "the slot of its own a blank entry is kept in",
      `rows["a"] := {email: "", n: 1}`,
      `${LEAD("rows", '""', "email")}. An entry that starts out empty is kept in a slot of its own, as that slot's default, and added once it is filled in${TAIL}`,
    ],
    [
      "nothing more where neither helps",
      `none := Some("x")`,
      `${LEAD("none", '"x"', "email")}${TAIL}`,
    ],
  ])("names %s", (_, body, message) => {
    expect(pointedDiagnosticsOf(withReducer(DEFS, body)).map((d) => d.message)).toEqual([message]);
  });
});
