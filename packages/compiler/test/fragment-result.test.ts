// A `null` type lands in every typed position, so a member that answered one let a value of any
// type into a slot, and left the members chained after it unchecked.

import { describe, expect, it } from "vitest";
import { errorsOf, pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const DEFS = `type Color = Red | Blue(Int)
type Pick = Some(Int) | None
type Shade = Some(Color) | None
type Maybe(T) = Some(T) | None
type Tagged = {tags: Set(Text)}
slot xs : List(Int)         = [1, 2]
slot ts : List(Text)        = ["a"]
slot fs : List(Float)       = [0.5]
slot m  : Map(Text, Int)    = {"k": 1}
slot o  : Option(Int)       = Some(1)
slot r  : Result(Int, Text) = Ok(1)
slot pk : Pick              = Some(1)
slot my : Maybe(Int)        = Some(1)
slot seen : Set(Int)        = [3]
fn double(n: Int) -> Int = n * 2
fn label(n: Int) -> Text = n.show
fn sum(acc: Int, x: Int) -> Int = acc + x`;

/** The errors of writing `rhs` to a slot of type `type`, each with the text it is reported at. */
const landing = (type: string, start: string, rhs: string) =>
  pointedErrorsOf(withReducer(`${DEFS}\nslot res : ${type} = ${start}`, `res := ${rhs}`));

const summaries = (type: string, start: string, rhs: string) =>
  summariesOf(withReducer(`${DEFS}\nslot res : ${type} = ${start}`, `res := ${rhs}`));

describe("a call whose result its argument decides has a type", () => {
  // `Bytes` is no type of any of these, so the message names the type each one has.
  it.each([
    ["xs.map($1.show)", "List(Text)"],
    ["xs.map(label)", "List(Text)"],
    ["xs.map({n: $1})", "List({n: Int})"],
    ["m.entries.map($2)", "List(Int)"],
    ["m.map($2.show)", "Map(Text, Text)"],
    ["o.map($1.show)", "Option(Text)"],
    ["r.map($1.show)", "Result(Text, Text)"],
    ["r.map-err($1.length)", "Result(Int, Int)"],
    ["o.flat-map(Some($1.show))", "Option(Text)"],
    ["o.flat-map(None)", "Option(?)"],
    ["r.flat-map(Ok($1.show))", "Result(Text, Text)"],
    ['r.flat-map(Err("no"))', "Result(?, Text)"],
    ['xs.fold("", $1 + $2.show)', "Text"],
    ["xs.fold(0, sum)", "Int"],
    ["xs.fold(0, $1 + 0.5)", "Float"],
    ["xs.fold([], [$2.show].concat($1))", "List(Text)"],
    ["xs.fold([], $1.push($2.show))", "List(?)"],
    ["xs.fold(seen, $1.add($2))", "Set(Int)"],
    ["xs.zip(ts)", "List(Tuple(Int, Text))"],
    ["xs.zip([])", "List(Tuple(Int, ?))"],
  ])("%s is a %s", (rhs, type) => {
    expect(summaries("Bytes", 'Bytes.from-text("")', rhs)).toEqual([
      `E0201 Expected Bytes but got ${type}`,
    ]);
  });

  it.each([
    ["pk.map($1.show)", "Option(Text)"],
    ["pk.flat-map(Some($1 + 1))", "Pick"],
    ["pk.flat-map(None)", "Pick"],
    ["my.flat-map(Some($1.show))", "Maybe(Text)"],
    ["my.flat-map(None)", "Maybe(?)"],
  ])("over a program's own union, %s is a %s", (rhs, type) => {
    expect(summaries("Bytes", 'Bytes.from-text("")', rhs)).toEqual([
      `E0201 Expected Bytes but got ${type}`,
    ]);
  });
});

describe("the result is held to the place it lands in", () => {
  it.each([
    ["List(Int)", "[]", "xs.map($1.show)", "$1.show)", "Expected Int but got Text"],
    ["List(Int)", "[]", "xs.map(label)", "label)", "Expected Int but got Text"],
    ["Map(Text, Int)", "{}", "m.map($2.show)", "$2.show)", "Expected Int but got Text"],
    ["Option(Int)", "None", "o.map($1.show)", "$1.show)", "Expected Int but got Text"],
    ["Result(Int, Text)", "Ok(1)", "r.map($1.show)", "$1.show)", "Expected Int but got Text"],
    [
      "Result(Int, Text)",
      "Ok(1)",
      "r.map-err($1.length)",
      "$1.length)",
      "Expected Text but got Int",
    ],
    ["Option(Int)", "None", "o.flat-map(Some($1.show))", "$1.show))", "Expected Int but got Text"],
  ])("into a %s, reads the answer of `%s %s` where it is written", (type, start, rhs, at, message) => {
    expect(landing(type, start, rhs)).toEqual([{ code: "E0201", message, text: at }]);
  });

  it.each([
    ["Int", "0", 'xs.fold("", $1 + $2.show)', "Expected Int but got Text"],
    ["List(Int)", "[]", "xs.zip(ts)", "Expected List(Int) but got List(Tuple(Int, Text))"],
    ["Map(Int, Int)", "{}", "m.map($2 + 1)", "Expected Map(Int, Int) but got Map(Text, Int)"],
    [
      "Result(Text, Int)",
      'Ok("")',
      "r.map($1.show)",
      "Expected Result(Text, Int) but got Result(Text, Text)",
    ],
    ["Maybe(Int)", "None", "o.flat-map(Some($1))", "Expected Maybe(Int) but got Option(Int)"],
  ])("into a %s, reports the call where its own type does not fit", (type, start, rhs, message) => {
    expect(landing(type, start, rhs)).toEqual([{ code: "E0201", message, text: rhs }]);
  });

  it.each([
    ["List(Int)", "[]", "xs.map($1 * 2)"],
    ["List(Int)", "[]", "xs.map(double)"],
    ["List(Float)", "[]", "xs.map($1)"],
    ["List(Color)", "[]", "xs.map(if $1 > 1 then Blue($1) else Red)"],
    ["List(Option(Int))", "[]", "xs.map(if $1 > 1 then Some($1) else None)"],
    ["List(Text)", "[]", 'xs.map(["a", "b"].get($1).get-or("none"))'],
    ["Map(Text, Float)", "{}", "m.map($2)"],
    ["Option(Color)", "None", "o.map(Blue($1))"],
    ["Pick", "None", "pk.map($1 + 1)"],
    ["Pick", "None", "pk.map($1 + 1).filter($1 > 0)"],
    ["Option(Int)", "None", "pk.map($1 + 1)"],
    ["Shade", "None", "o.map(Blue($1))"],
    ["Pick", "None", "pk.flat-map(Some($1 + 1))"],
    ["Maybe(Text)", "None", "my.flat-map(Some($1.show))"],
    ["Result(Text, Text)", 'Ok("")', "r.map($1.show)"],
    ["Result(Int, Int)", "Ok(1)", "r.map-err($1.length)"],
    ["Set(Int)", "[]", "xs.fold(seen, $1.add($2))"],
    ["Float", "0.0", "xs.fold(0, $1 + $2)"],
    ["List(Tuple(Int, Text))", "[]", "xs.zip(ts)"],
    ["List(Tuple(Float, Text))", "[]", "xs.zip([])"],
  ])("into a %s, accepts `%s %s`", (type, start, rhs) => {
    expect(landing(type, start, rhs)).toEqual([]);
  });

  it("reports a fold's fragment that does not answer the accumulator, and nothing beside it", () => {
    expect(landing("Text", '""', "xs.fold(0, $1.show)")).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: "$1.show)" },
    ]);
  });

  it("reports a flat-map's answer that is no container once", () => {
    expect(landing("Option(Text)", "None", "o.flat-map($1 + 1)")).toEqual([
      { code: "E0201", message: "Expected Option(?) but got Int", text: "$1 + 1)" },
    ]);
    expect(landing("Result(Int, Text)", "Ok(1)", "r.flat-map(Err($1))")).toEqual([
      { code: "E0201", message: "Expected Text but got Int", text: "$1))" },
    ]);
  });
});

describe("a member chained after one is checked", () => {
  it.each([
    ['xs.map($1 * 2).push("w")', "Expected Int but got Text"],
    ['xs.map($1 * 2).filter($1 > 0).push("w")', "Expected Int but got Text"],
    ['xs.fold([], [$2].concat($1)).push("w")', "Expected Int but got Text"],
  ])("`%s` reports the argument", (rhs, message) => {
    expect(landing("List(Int)", "[]", rhs)).toEqual([{ code: "E0201", message, text: '"w")' }]);
  });

  it.each([
    ["xs.map($1.show).size", 'Type "List" has no member ".size" — it is a member of Map / Set'],
    ["o.map($1).length", 'Type "Option" has no member ".length" — it is a member of List / Text'],
    [
      "xs.fold(0, $1 + $2).length",
      'Type "Int" has no member ".length" — it is a member of List / Text',
    ],
  ])("`%s` names a member the result lacks", (rhs, message) => {
    expect(errorsOf(withReducer(DEFS, `res := ${rhs}`)).map((e) => e.message)).toContain(message);
  });

  it("hands a zipped pair to the next fragment by its halves' types", () => {
    expect(landing("List(Int)", "[]", "xs.zip(ts).map($2)")).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: "$2)" },
    ]);
  });

  it("hands a list a fragment answers to the next fragment whole", () => {
    expect(landing("List(Int)", "[]", "xs.map([$1, $1]).map($1.length)")).toEqual([]);
  });
});
