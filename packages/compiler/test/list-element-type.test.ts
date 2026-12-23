// Codegen lowers `join` to the platform's, which writes each element as JavaScript does, so a
// list of anything but `Text` would put a record into the text as `[object Object]`. The runtime's
// `sort` orders elements that are neither all numbers nor all `Text` by that same writing, which
// leaves a list of records as it is and puts a list of `Bool`s in the order of their names.

import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type Row   = {name: Text, n: Int}
type Color = Red | Green | Blue
type Slug  = nominal Text
type Short = Text where len-lt(9)
type Cents = nominal Int
type Name  = Text
type Tags  = List(Text)
type Ids   = nominal List(Int)
type Job   = {name: Text, handle: EffectId}
slot rows  : List(Row)         = []
slot cs    : List(Color)       = []
slot bs    : List(Bool)        = []
slot by    : List(Bytes)       = []
slot os    : List(Option(Int)) = []
slot xss   : List(List(Text))  = []
slot nss   : List(List(Int))   = []
slot nums  : List(Int)         = []
slot byId  : Ids               = []
slot m     : Map(Text, Int)    = {}
slot perId : Map(Text, Option(Int)) = {}
slot ids   : List(EffectId)    = []
slot jobs  : List(Job)         = []
slot files : List(File)        = []
slot fs    : List(Float)       = []
slot ats   : List(Time)        = []
slot pays  : List(Cents)       = []
slot ts    : List(Text)        = []
slot names : List(Name)        = []
slot tags  : Tags              = []
slot slugs : List(Slug)        = []
slot short : List(Short)       = []`;

const errors = (expr: string) =>
  pointedErrorsOf(withApp(`${DEFS}\ntile App = column(text((${expr}).show))`));

describe("sort takes a list with an order", () => {
  it.each([
    ["rows", "Row"],
    ["bs", "Bool"],
    ["os", "Option(Int)"],
    ["cs", "Color"],
    ["by", "Bytes"],
    ["xss", "List(Text)"],
    ["m.entries", "Tuple(Text, Int)"],
    ["rows.map($1.n > 0)", "Bool"],
  ])("`%s.sort` is E0201 at the member, naming %s, however it is written", (list, element) => {
    for (const call of [`${list}.sort`, `${list}.sort()`]) {
      expect(errors(call), call).toEqual([
        {
          code: "E0201",
          message: `".sort" orders its elements as "<" does, which needs a number, Text or Time, but these are ${element} — sort-by orders them by a key`,
          text: `${call}).show))`,
        },
      ]);
    }
  });

  it.each([
    ["ids", "EffectId"],
    ["[Decoder.Text]", "Decoder"],
  ])("suggests no key for the handles of `%s`, which have no member", (list, element) => {
    expect(errors(`${list}.sort`)).toEqual([
      {
        code: "E0201",
        message: `".sort" orders its elements as "<" does, which needs a number, Text or Time, but these are ${element}`,
        text: `${list}.sort).show))`,
      },
    ]);
  });

  it("takes a list of `Bool`s, `List`s or pairs through a key", () => {
    for (const keyed of [
      "bs.sort-by(if $1 then 1 else 0)",
      'xss.sort-by($1.join(","))',
      "m.entries.sort-by($1)",
    ]) {
      expect(errors(keyed), keyed).toEqual([]);
    }
  });

  it.each([
    "nums",
    "fs",
    "ts",
    "ats",
    "pays",
    "slugs",
    "short",
    "rows.map($1.name)",
    "[3, 1]",
    "[]",
    "[rows].fold({}, $2)",
  ])("`%s.sort` is accepted", (list) => {
    expect(errors(`${list}.sort`)).toEqual([]);
    expect(errors(`${list}.sort()`)).toEqual([]);
  });

  it("leaves a record's own field of the name alone", () => {
    const src = withApp(`slot prefs : {sort: Bool} = {sort: true}
tile App = column(text(prefs.sort.show))`);
    expect(pointedErrorsOf(src)).toEqual([]);
  });
});

/** E0201 for `<list>.join(",")` over a list of `element`, ending in `hint`. */
const refused = (list: string, element: string, hint: string) => [
  {
    code: "E0201",
    message: `".join" joins Text elements, but these are ${element}${hint}`,
    text: `${list}.join(",")).show))`,
  },
];

const PAIR = '$1.show + " " + $2.show';

describe("join takes a list of Text", () => {
  it.each([
    ["nums", "Int", "$1.show"],
    ["pays", "Cents", "$1.show"],
    ["fs", "Float", "$1.show"],
    ["bs", "Bool", "$1.show"],
    ["ats", "Time", "$1.show"],
    ["by", "Bytes", "$1.show"],
    ["rows", "Row", "$1.show"],
    ["cs", "Color", "$1.show"],
    ["byId", "Int", "$1.show"],
    ["nss", "List(Int)", "$1.show"],
    ["xss", "List(Text)", "$1.join(sep)"],
    ["m.entries", "Tuple(Text, Int)", PAIR],
    ["ts.zip(nums)", "Tuple(Text, Int)", PAIR],
    ["nums.map($1 * 2)", "Int", "$1.show"],
    ["[1, 2]", "Int", "$1.show"],
  ])("`%s.join` is E0201 at the call, naming %s, and `.map(%s)` mends it", (list, element, text) => {
    expect(errors(`${list}.join(",")`)).toEqual(
      refused(list, element, ` — map each to its text first, as .map(${text}).join(sep) does`),
    );
    expect(errors(`${list}.map(${text.replace("sep", '","')}).join(",")`)).toEqual([]);
  });

  it.each([
    ["os", "Option(Int)"],
    ["perId.entries", "Tuple(Text, Option(Int))"],
    ["jobs", "Job"],
    ["ids.zip(nums)", "Tuple(EffectId, Int)"],
    ["files", "File"],
  ])("suggests no `show` for `%s`, whose %s it does not write whole", (list, element) => {
    expect(errors(`${list}.join(",")`)).toEqual(
      refused(list, element, " — map each to its text first"),
    );
  });

  it.each([
    ["ids", "EffectId"],
    ["[Decoder.Text]", "Decoder"],
  ])("suggests no text for the handles of `%s`, which have none", (list, element) => {
    expect(errors(`${list}.join(",")`)).toEqual(refused(list, element, ""));
  });

  it("takes a Text separator", () => {
    expect(errors("ts.join(1)")).toEqual([
      { code: "E0201", message: "Expected Text but got Int", text: "1)).show))" },
    ]);
  });

  it.each([
    "ts",
    "names",
    "tags",
    "slugs",
    "short",
    'xss.map($1.join("-"))',
    "rows.map($1.name)",
    "nums.map($1.show)",
    '"a b".split(" ")',
    "[]",
    "nums.fold([], $1.push($2.show))",
    "[ts].fold({}, $2)",
  ])("`%s.join` is accepted", (list) => {
    expect(errors(`${list}.join(",")`)).toEqual([]);
  });
});
