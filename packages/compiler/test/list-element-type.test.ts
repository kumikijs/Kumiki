// A `List` member that needs something of its elements runs on any: `join` puts a record into the
// text as `[object Object]`, and `sort` answers a list with no order as it was.

import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type Row   = {name: Text, n: Int}
type Color = Red | Green | Blue
type Slug  = nominal Text
type Short = Text where len-lt(9)
type Cents = nominal Int
slot rows  : List(Row)         = []
slot cs    : List(Color)       = []
slot bs    : List(Bool)        = []
slot by    : List(Bytes)       = []
slot os    : List(Option(Int)) = []
slot xss   : List(List(Text))  = []
slot nums  : List(Int)         = []
slot ids   : List(EffectId)    = []
slot fs    : List(Float)       = []
slot ats   : List(Time)        = []
slot pays  : List(Cents)       = []
slot ts    : List(Text)        = []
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
    ["ids", "EffectId"],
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

describe("join takes a list of Text", () => {
  it.each([
    ["nums", "Int"],
    ["by", "Bytes"],
    ["rows", "Row"],
    ["cs", "Color"],
    ["os", "Option(Int)"],
    ["xss", "List(Text)"],
    ["nums.map($1 * 2)", "Int"],
    ["[1, 2]", "Int"],
  ])("`%s.join` is E0201 at the call, naming %s", (list, element) => {
    const call = `${list}.join(",")`;
    expect(errors(call)).toEqual([
      {
        code: "E0201",
        message: `".join" joins Text elements, but these are ${element} — map each to its text first, as .map($1.show).join(sep) does`,
        text: `${call}).show))`,
      },
    ]);
  });

  it("suggests no text for a handle, which has none", () => {
    expect(errors('ids.join(",")')).toEqual([
      {
        code: "E0201",
        message: '".join" joins Text elements, but these are EffectId',
        text: 'ids.join(",")).show))',
      },
    ]);
  });

  it("takes a Text separator", () => {
    expect(errors("ts.join(1)")).toEqual([
      { code: "E0201", message: "Expected Text but got Int", text: "1)).show))" },
    ]);
  });

  it.each([
    "ts",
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
