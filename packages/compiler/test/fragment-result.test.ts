// A call with no type lands in every typed position and leaves the members chained after it
// unchecked.

import { describe, expect, it } from "vitest";
import { errorsOf, pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const DEFS = `type Color = Red | Blue(Int)
type Pick = Some(Int) | None
type Shade = Some(Color) | None
type Maybe(T) = Some(T) | None
type Tagged = {tags: Set(Text)}
type Ids = {ids: Set(Int)}
type Slot = Some(Int) | Nope
type Load(T) = Ok(T) | Err(Text)
type Cell = Empty | Full(Int)
type Held = {at: Slot}
slot xs : List(Int)         = [1, 2]
slot ts : List(Text)        = ["a"]
slot fs : List(Float)       = [0.5]
slot m  : Map(Text, Int)    = {"k": 1}
slot o  : Option(Int)       = Some(1)
slot r  : Result(Int, Text) = Ok(1)
slot pk : Pick              = Some(1)
slot my : Maybe(Int)        = Some(1)
slot seen : Set(Int)        = [3]
slot ids : Ids              = {ids: [3]}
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
    ["xs.fold([], $1.push($2.show))", "List(Text)"],
    ["xs.fold(seen, $1.add($2))", "Set(Int)"],
    ["xs.fold(seen, [$2])", "Set(Int)"],
    ["xs.fold(ids, {ids: [$2]})", "Ids"],
    [
      "xs.fold({a: [], b: [], c: []}, {a: [$2], b: $1.a, c: $1.b})",
      "{a: List(Int), b: List(Int), c: List(Int)}",
    ],
    [
      "xs.fold({a: [], b: [], c: [], d: []}, {a: [$2], b: $1.a, c: $1.b, d: $1.c})",
      "{a: List(Int), b: List(Int), c: List(Int), d: List(Int)}",
    ],
    [
      "xs.fold({a: [], b: [], c: [], d: [], e: []}, {a: [$2], b: $1.a, c: $1.b, d: $1.c, e: $1.d})",
      "{a: List(Int), b: List(Int), c: List(Int), d: List(Int), e: List(?)}",
    ],
    ["xs.zip(ts)", "List(Tuple(Int, Text))"],
    ["xs.zip([])", "List(Tuple(Int, ?))"],
    ["xs.to-map($1.show)", "Map(Text, Int)"],
    ["xs.to-map(label)", "Map(Text, Int)"],
    ["m.entries.to-map($2)", "Map(Int, Tuple(Text, Int))"],
    ['xs.to-map(ids[ts.join("")])', "Map(?, Int)"],
    ["xs.group-by($1 > 1)", "Map(Bool, List(Int))"],
    ["ts.to-set", "Set(Text)"],
    ["xs.map($1.show).to-set()", "Set(Text)"],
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

describe("a receiver that leaves a type open reads it from the value placed there", () => {
  it.each([
    ["[].push(1)", "List(Int)"],
    ['[].prepend(ids[ts.join("")])', "List(?)"],
    ["[].concat(ts)", "List(Text)"],
    ["[].concat([])", "List(?)"],
    ["[None].push(Some(1))", "List(Option(Int))"],
    ["[{at: None}].push({at: Some(1)})", "List({at: Option(Int)})"],
    ["[].push(Red).push(Blue(1))", "List(Color)"],
    ['{"a": None}.insert("b", Some(1))', "Map(Text, Option(Int))"],
    ['{"a": None}.merge({"b": Some(1)})', "Map(Text, Option(Int))"],
    ["(None).or(Some(1))", "Option(Int)"],
    ["(None).or(None)", "Option(?)"],
    ['(None).get-or("a")', "Text"],
    ['Err("x").or(Ok(1))', "Result(Int, Text)"],
    ['Ok(1).or(Err("x"))', "Result(Int, Text)"],
    ["Err(Empty).or(Err(Full(1)))", "Result(?, Cell)"],
    ["xs.fold(None, $1.or(Some($2)))", "Option(Int)"],
  ])("%s is a %s", (rhs, type) => {
    expect(summaries("Bytes", 'Bytes.from-text("")', rhs)).toEqual([
      `E0201 Expected Bytes but got ${type}`,
    ]);
  });

  it.each([
    ["List(Int)", "[]", '[].push("a")', "List(Text)"],
    ["List(Int)", "[]", '[].concat(["a"])', "List(Text)"],
    ["Option(Int)", "None", 'xs.fold(None, $1.or(Some("a")))', "Option(Text)"],
    ["Result(Int, Text)", "Ok(1)", 'Err("x").or(Ok("a"))', "Result(Text, Text)"],
    ["Pick", "None", 'xs.fold(None, $1.or(Some("a")))', "Option(Text)"],
    ["Load(Int)", "Ok(1)", "Ok(1).or(Err(2))", "Result(Int, Int)"],
    ["Slot", "Nope", "xs.fold(None, $1.or(Some($2)))", "Option(Int)"],
    // `Slot` has no `None`, so a list a `None` is pushed on is no list of it.
    ["List(Slot)", "[]", "[Some(1)].push(None)", "List(Option(Int))"],
  ])("into a %s that is another type (start %s), refuses `%s`", (type, start, rhs, got) => {
    expect(landing(type, start, rhs)).toEqual([
      { code: "E0201", message: `Expected ${type} but got ${got}`, text: rhs },
    ]);
  });

  it.each([
    ["List(Float)", "[]", "[].push(1)"],
    ["List(Pick)", "[]", "[None].push(Some(1))"],
    ["List(Slot)", "[]", "[Some(1)].push(Some(2))"],
    ["Option(Float)", "None", "(None).or(Some(1))"],
    ["Pick", "None", "(None).or(Some(1))"],
    ["Load(Int)", "Ok(1)", 'Err("x").or(Ok(1))'],
  ])("into a %s (start %s), accepts `%s`", (type, start, rhs) => {
    expect(landing(type, start, rhs)).toEqual([]);
  });

  it("checks a value chained after against the type the first one made", () => {
    expect(landing("List(Int)", "[]", '[].push(1).push("a")')).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: '"a")' },
    ]);
  });

  it("refuses a parenthesized `None` with another type, at the value", () => {
    expect(landing("Option(Int)", "None", '(None).or(Some("a"))')).toEqual([
      {
        code: "E0201",
        message: "Expected Option(Int) but got Option(Text)",
        text: 'None).or(Some("a"))',
      },
    ]);
  });

  it("is written as either tag, so a match on it needs both", () => {
    expect(summaries("Int", "0", "(match (None).or(Some(1)) with | None -> 0)")).toEqual([
      expect.stringMatching(/^E0227 This match on "Option\(Int\)" has no arm for Some\(_\)/),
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

  it.each([
    ["Text", '""', "xs.fold(0, $1.show)", "$1.show)", "Expected Int but got Text"],
    [
      "Map(Text, Int)",
      "{}",
      "xs.fold(0, {})",
      "{})",
      "Expected Int but got {}, an empty Map, Set or record",
    ],
    ["Text", '""', "xs.fold(seen, [$2.show])", "$2.show])", "Expected Int but got Text"],
  ])("into a %s, reports a fold's fragment that does not answer the accumulator, and nothing beside it: `%s %s`", (type, start, rhs, at, message) => {
    expect(landing(type, start, rhs)).toEqual([{ code: "E0201", message, text: at }]);
  });

  // `{v: …}["v" + ""]` is an answer of no type, whatever it is called with.
  it.each([
    ["Text", '""', 'xs.fold(0, {v: $1.show}["v" + ""])'],
    ["Int", "0", 'xs.fold(0, {v: $1.show}["v" + ""]).length'],
    ["List(Int)", "[]", 'xs.map({v: $1}["v" + ""])'],
    ["Result(Int, Int)", "Ok(1)", 'r.map-err({v: $1.length}["v" + ""])'],
    ["Option(Text)", "None", 'o.flat-map({v: Some($1.show)}["v" + ""])'],
    ["List(Text)", "[]", "xs.zip([]).map(xs.fold($2, 5))"],
    ["List(List(Int))", "[]", "xs.map([])"],
    ["Option(Text)", "None", "o.flat-map(None)"],
  ])("into a %s, holds nothing against a fragment whose result is undecided: `%s %s`", (type, start, rhs) => {
    expect(landing(type, start, rhs)).toEqual([]);
  });

  // The value is the init, an answer, or what an answer reads off either, so it may be any of their
  // tags. `Slot` has a `Some(Int)` but no `None`, and `Pick` has both.
  it.each([
    ["Slot", "Nope", "xs.fold(None, Some($2))", "Expected Slot but got Option(Int)"],
    ["Slot", "Nope", "xs.fold(Some(1), None)", "Expected Slot but got Option(Int)"],
    [
      "Held",
      "{at: Nope}",
      "xs.fold({at: None}, {at: Some($2)})",
      "Expected Held but got {at: Option(Int)}",
    ],
    [
      "{a: Slot, b: Slot}",
      "{a: Nope, b: Nope}",
      "xs.fold({a: Some(1), b: Some(1)}, {a: Some($2), b: if $2 > 1 then None else $1.b})",
      "Expected {a: Slot, b: Slot} but got {a: Option(Int), b: Option(Int)}",
    ],
    [
      "{a: Pick, b: Slot}",
      "{a: None, b: Nope}",
      "xs.fold({a: Some(1), b: Some(1)}, {a: None, b: $1.a})",
      "Expected {a: Pick, b: Slot} but got {a: Option(Int), b: Option(Int)}",
    ],
    [
      "{a: Pick, b: Pick, c: Pick, d: Pick, e: Slot}",
      "{a: None, b: None, c: None, d: None, e: Nope}",
      "xs.fold({a: Some(1), b: Some(1), c: Some(1), d: Some(1), e: Some(1)}, {a: None, b: $1.a, c: $1.b, d: $1.c, e: $1.d})",
      "Expected {a: Pick, b: Pick, c: Pick, d: Pick, e: Slot} but got {a: Option(Int), b: Option(Int), c: Option(Int), d: Option(Int), e: Option(Int)}",
    ],
    [
      "{at: Slot, n: Float}",
      "{at: Nope, n: 0.0}",
      "xs.fold({at: Some(1), n: 0.5}, {at: None, n: $2})",
      "Expected {at: Slot, n: Float} but got {at: Option(Int), n: Float}",
    ],
  ])("into a %s, reports a fold that may answer its init's variant: `%s %s`", (type, start, rhs, message) => {
    expect(landing(type, start, rhs)).toEqual([{ code: "E0201", message, text: rhs }]);
  });

  it.each([
    ["Pick", "None", "xs.fold(None, Some($2))"],
    ["Pick", "None", "xs.fold(Some(1), None)"],
    ["Slot", "Nope", "xs.fold(Some(1), Some($2))"],
    ["{at: Pick}", "{at: None}", "xs.fold({at: None}, {at: Some($2)})"],
    [
      "{a: Pick, b: Slot}",
      "{a: None, b: Nope}",
      "xs.fold({a: None, b: Some(1)}, {a: $1.b, b: $1.b})",
    ],
    ["List(Pick)", "[]", "xs.fold([], $1.concat([Some($2)]))"],
    ["List(Pick)", "[]", "xs.fold([], [Some($2)].concat($1))"],
  ])("into a %s, accepts a fold whose every variant is one of its own: `%s %s`", (type, start, rhs) => {
    expect(landing(type, start, rhs)).toEqual([]);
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
    ['xs.fold(seen, [$2]).to-list.push("w")', "Expected Int but got Text"],
  ])("`%s` reports the argument", (rhs, message) => {
    expect(landing("List(Int)", "[]", rhs)).toEqual([{ code: "E0201", message, text: '"w")' }]);
  });

  it.each([
    [
      "xs.map($1.show).size",
      'Type "List" has no member ".size" — it is a member of Map / Set; did you mean ".length"?',
    ],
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
