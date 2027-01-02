import { describe, expect, it } from "vitest";
import { pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const source = (select: string): string =>
  withApp(`type Size = S | L
type Color = Red | Blue
type PostId = nominal Text
type Form = {size: Size, count: Int}
slot fruit : Text = "a"
slot n     : Int = 0
slot rate  : Float = 0.5
slot flag  : Bool = true
slot size  : Size = S
slot pick  : Option(Int) = None
slot post  : PostId = "p1"
slot named : Text where nonempty = "a"
slot at    : {x: Int} = {x: 1}
slot form  : Form = {size: S, count: 0}
slot rows  : List(Form) = [{size: S, count: 0}]
slot one   : {label: Text, value: Text} = {label: "A", value: "a"}
slot texts : List({label: Text, value: Text}) = [{label: "A", value: "a"}]
slot wide  : List({label: Text, value: Int, hint: Text}) = [{label: "A", value: 1, hint: "h"}]
fn sizes() -> List({label: Text, value: Size}) = [{label: "Small", value: S}]
tile App = ${select}`);

/** Each error of `select`, with the source text from where it points to the end of its line. */
const errors = (select: string) =>
  pointedErrorsOf(source(select)).map((e) => [`${e.code} ${e.message}`, e.text]);

const writes = (value: string, bound: string): string =>
  `E0201 select(bind=…) writes the chosen option's value, which is ${value}, but the bound value is ${bound}`;

const options = (...values: string[]): string =>
  `[${values.map((v) => `{label: "x", value: ${v}}`).join(", ")}]`;

describe("a select writes the chosen option's value to the slot it binds", () => {
  it.each<[string, string, [message: string, at: string][]]>([
    [
      "each literal entry is reported at its value",
      `select(bind=fruit, options=${options("Some(1)", '"b"', "None")})`,
      [
        [
          `E0201 Expected Text but got variant "Some"`,
          `Some(1)}, {label: "x", value: "b"}, {label: "x", value: None}])`,
        ],
        [`E0201 Expected Text but got variant "None"`, "None}])"],
      ],
    ],
    [
      "digits written as text into an Int",
      `select(bind=n, options=${options('"1"')})`,
      [["E0201 Expected Int but got Text", '"1"}])']],
    ],
    [
      "a variant of another union",
      `select(bind=size, options=${options("S", "Red")})`,
      [[`E0216 Variant "Red" is not a member of type "Size"`, "Red}])"]],
    ],
    [
      "an option list held by a slot",
      "select(bind=n, options=texts)",
      [[writes("Text", "Int"), "texts)"]],
    ],
    [
      "an option list a fn answers",
      "select(bind=fruit, options=sizes())",
      [[writes("Size", "Text"), "sizes())"]],
    ],
    [
      "an option held by a slot, among literal ones",
      `select(bind=n, options=[{label: "x", value: 1}, one])`,
      [[writes("Text", "Int"), "one])"]],
    ],
    [
      "the branch that is wrong",
      `select(bind=n, options=if flag then wide else texts)`,
      [[writes("Text", "Int"), "texts)"]],
    ],
    [
      "the entry's branch that is wrong",
      `select(bind=n, options=[if flag then {label: "x", value: 1} else {label: "x", value: "b"}])`,
      [["E0201 Expected Int but got Text", '"b"}])']],
    ],
    [
      "a let's body, read in its scope",
      `select(bind=n, options=let t = "b" in [{label: "x", value: t}])`,
      [["E0201 Expected Int but got Text", "t}])"]],
    ],
    [
      "a record field bound",
      `select(bind=form.count, options=${options("S")})`,
      [[`E0201 Expected Int but got variant "S"`, "S}])"]],
    ],
    [
      "a field through an index",
      "select(bind=rows[0].count, options=texts)",
      [[writes("Text", "Int"), "texts)"]],
    ],
    [
      "an Int list into an Option, which the select never wraps in Some",
      "select(bind=pick, options=wide)",
      [[writes("Int", "Option(Int)"), "wide)"]],
    ],
    [
      "both props in the block",
      "select() {bind: n, options: texts}",
      [[writes("Text", "Int"), "texts}"]],
    ],
  ])("%s", (_what, select, want) => {
    expect(errors(select)).toEqual(want);
  });

  it.each([
    ["a union from a fn", "select(bind=size, options=sizes())"],
    ["a union from literals", `select(bind=size, options=${options("S", "L")})`],
    ["an Option", `select(bind=pick, options=${options("Some(1)", "None")})`],
    ["an Int into a Float", "select(bind=rate, options=wide)"],
    ["a literal Int into a Float", `select(bind=rate, options=${options("1", "0.5")})`],
    ["literals into a nominal", `select(bind=post, options=${options('"p1"', '"p2"')})`],
    ["literals into a refined Text", `select(bind=named, options=${options('"a"')})`],
    ["a record", `select(bind=at, options=${options("{x: 1}")})`],
    ["options that carry more fields", "select(bind=n, options=wide)"],
    ["no option", 'select(bind=n, options=[], placeholder="None yet")'],
    ["no bind", "select(options=texts, value=n)"],
  ])("takes %s", (_what, select) => {
    expect(summariesOf(source(select))).toEqual([]);
  });

  it("leaves a bind through a member to its own error", () => {
    const select = `select(bind=n.show, options=${options("1")})`;
    expect(errors(select)).toEqual([
      [
        `E0602 Cannot bind through ".show": it is a member of "Int", not a field`,
        'n.show, options=[{label: "x", value: 1}])',
      ],
    ]);
  });

  it("leaves a bind that names no slot, and options that are no options, to their own errors", () => {
    expect(errors("select(bind=nope, options=texts)")).toEqual([
      [`E0103 Reference to undefined name "nope"`, "nope, options=texts)"],
    ]);
    expect(errors(`select(bind=n, options=["a"])`)).toEqual([
      ["E0201 Expected {label: Text, value} but got Text", '"a"])'],
    ]);
  });
});
