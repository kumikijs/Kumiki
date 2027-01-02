import { describe, expect, it } from "vitest";
import { apartMessage, checkSource, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withReducer, withRoot } from "./helpers/programs.ts";

const DEFS = `type Color = Red | Green | Blue
type Cents = nominal Int
type Row   = {id: Int, title: Text}
slot n  : Int         = 0
slot t  : Text        = ""
slot f  : Float       = 0.5
slot b  : Bool        = false
slot c  : Color       = Red
slot y  : Cents       = 1
slot o  : Option(Int) = None
slot rs : List(Row)   = []`;

/** The errors of `let v = <value>` in a reducer, each with the text it points at. */
const errorsOfLet = (value: string) =>
  pointedErrorsOf(withReducer(DEFS, `let v = ${value}; n := 1`));

const apart = (text: string, message: string) => ({
  code: "E0201",
  message,
  text: expect.stringMatching(new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)),
});

describe("parts of one value that share no type, where none is declared", () => {
  it.each([
    ["an if", 'if b then n else "x"', '"x"', apartMessage("Int", "Text", "branch")],
    [
      "an else-if chain",
      'if b then 1 else if n > 1 then 2.5 else "x"',
      '"x"',
      apartMessage("Float", "Text", "branch"),
    ],
    [
      "a match",
      "match c with | Red -> n | Green -> true | Blue -> 2",
      "true",
      apartMessage("Int", "Bool", "arm"),
    ],
    ["a List", '[1, 2, "x", 3]', '"x"', apartMessage("Int", "Text", "item", 2)],
    [
      "a List of records with different fields",
      "[{a: 1}, {b: 2}]",
      "{b: 2}",
      apartMessage("{a: Int}", "{b: Int}", "item"),
    ],
    ["a Map's values", '{("a"): 1, ("b"): "x"}', '"x"', apartMessage("Int", "Text", "value")],
    ["a Map's keys", '{("a"): 1, (n): 2}', "n", apartMessage("Text", "Int", "key")],
  ])("reports %s", (_what, value, at, message) => {
    expect(errorsOfLet(value)).toEqual([apart(at, message)]);
  });

  it.each([
    ["an Int beside a Float", "if b then 1 else 2.5"],
    ["an Int beside a nominal of it", "if b then n else y"],
    ["tags of one union", "if b then Red else Blue"],
    ["a None beside a Some", "[None, Some(1), None]"],
    ["an empty List beside a filled one", "if b then [] else rs"],
    ["a record whose field the others hold a value of", "[{v: None}, {v: Some(1)}]"],
  ])("takes %s", (_what, value) => {
    expect(errorsOfLet(value)).toEqual([]);
  });

  it.each([
    ["two Lists", "if b then [1] else [1.5]", "List(Float)"],
    ["two records", 'if b then {a: n, c: t} else {a: 1.5, c: "x"}', "{a: Float, c: Text}"],
    ["Lists in a List", "[[1], [1.5]]", "List(List(Float))"],
    ["an Option and a Some", "[Some(1.5), Some(1)]", "List(Option(Float))"],
  ])("are read as one type part by part, as %s are", (_what, value, type) => {
    expect(pointedErrorsOf(withReducer(DEFS, `let v = ${value}; t := v`))).toMatchObject([
      { code: "E0201", message: `Expected Text but got ${type}` },
    ]);
  });

  it("reports the value once when what it is used for says nothing of its type", () => {
    expect(errorsOfLet('(if b then 1 else "x").abs')).toEqual([
      apart('"x"', apartMessage("Int", "Text", "branch")),
    ]);
  });

  it("is silent of parts one of which has no type to compare", () => {
    expect(errorsOfLet('[{v: n}["v" + ""], 1, 2]')).toEqual([]);
  });

  it("leaves a value of a declared type to that type", () => {
    expect(pointedErrorsOf(withReducer(DEFS, 'n := if b then 1 else "x"'))).toEqual([
      apart('"x"', "Expected Int but got Text"),
    ]);
  });
});

describe("parts that are each read on their own", () => {
  it.each([
    ["a part's content", 'text(if b then n else "x")'],
    [
      "a built-in's prop that takes several types",
      'grid(text("a"), cols=if b then 2 else "1fr 2fr")',
    ],
    [
      "what a fragment makes of each item",
      "select(options=rs.map({label: $1.title, value: if $1.id > 0 then $1.title else 0}))",
    ],
    ["the items a member is called on", 'text([1, "x"].map($1.show).join(","))'],
  ])("takes %s", (_what, tile) => {
    expect(checkSource(withRoot(tile, DEFS))).toEqual([]);
  });

  it.each([
    ["an encoder's argument", 'Json(if $1.is-empty then 0 else "x")'],
    ["what a fragment answers", 'Json($1.map(if $1 > 0 then $1 else "none"))'],
    [
      "a record a fragment answers",
      "Json({rows: $1.map({id: $1, note: if $1 > 0 then $1 else None})})",
    ],
  ])("takes %s in a map-request", (_what, body) => {
    const effect = `effect save cap=http.post in=List(Int) out=Result(Unit, HttpError) map-request={url: "/x", decode: Decoder.None, body: ${body}}`;
    expect(checkSource(withRoot("column()", `${DEFS}\n${effect}`))).toEqual([]);
  });

  it.each([
    ["a fn's parameter", 'text(twice(if b then 1 else "x").show)', "Int"],
    ["a default", 'text(rs.map($1.id).get(0).get-or(if b then 1 else "x").show)', "Int"],
  ])("are held to the type of %s all the same", (_what, tile, type) => {
    const fn = "fn twice(n: Int) -> Int = n * 2";
    expect(pointedErrorsOf(withRoot(tile, `${DEFS}\n${fn}`))).toMatchObject([
      { code: "E0201", message: `Expected ${type} but got Text` },
    ]);
  });
});
