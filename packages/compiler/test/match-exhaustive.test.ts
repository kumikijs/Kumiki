import { describe, expect, it } from "vitest";
import {
  nonExhaustiveMessage,
  pointedErrorsOf,
  posOf,
  summariesOf,
} from "./helpers/diagnostics.ts";
import { loadReducer } from "./helpers/module.ts";
import { withButtonApp, withReducer } from "./helpers/programs.ts";

const DEFS = `type Color = Red | Green | Blue
type Dim = { w: Int }
type Shape = Circle(Dim) | Square(Dim)
type Outer = Wrap(Color) | Bare
type Load(T) = Idle | Loaded(T)
type Ticket = { title: Text, status: Color }
slot c  : Color             = Blue
slot o  : Option(Int)       = None
slot r  : Result(Int, Text) = Err("e")
slot b  : Bool              = true
slot k  : Int               = 4
slot t  : Text              = "x"
slot s  : Shape             = Square({w: 3})
slot w  : Outer             = Bare
slot l  : Load(Int)         = Idle
slot tk : Ticket            = {title: "a", status: Blue}
slot cs : List(Color)       = [Red, Blue]
slot n  : Int               = 0
slot ns : List(Int)         = []
slot nm : Text              = ""`;

const diagnostics = (defs: string) => summariesOf(withButtonApp(`${DEFS}\n${defs}`));
const inReducer = (body: string) => summariesOf(withReducer(DEFS, body));

const missing = (type: string, witnesses: string) =>
  `E0227 ${nonExhaustiveMessage(type, witnesses)}`;

describe("a value match whose arms leave a value out", () => {
  it("names the variant of a union it has no arm for, in a reducer and in a tile", () => {
    const reducer = `reducer r on=ui.click(B) do= n := match c with | Red -> 1 | Green -> 2`;
    const tile = `tile Name = text("name: " + (match c with | Red -> "r" | Green -> "g"))`;
    const message = missing("Color", "Blue").slice("E0227 ".length);
    expect(pointedErrorsOf(withButtonApp(`${DEFS}\n${reducer}\n${tile}`))).toEqual([
      { code: "E0227", message, text: "match c with | Red -> 1 | Green -> 2" },
      { code: "E0227", message, text: 'match c with | Red -> "r" | Green -> "g"))' },
    ]);
  });

  it.each([
    [
      "an Option with no None arm",
      `n := match o with | Some(v) -> v`,
      missing("Option(Int)", "None"),
    ],
    [
      "an Option with no Some arm",
      `n := match o with | None -> 0`,
      missing("Option(Int)", "Some(_)"),
    ],
    [
      "a Result with no Err arm",
      `n := match r with | Ok(v) -> v`,
      missing("Result(Int, Text)", "Err(_)"),
    ],
    [
      "a union of record payloads",
      `n := match s with | Circle(d) -> d.w`,
      missing("Shape", "Square(_)"),
    ],
    [
      "a union whose payload is a union",
      `n := match w with | Wrap(x) -> 1`,
      missing("Outer", "Bare"),
    ],
    ["a generic union", `n := match l with | Loaded(v) -> v`, missing("Load(Int)", "Idle")],
    [
      "a record field of union type",
      `n := match tk.status with | Red -> 1`,
      missing("Color", "Green, Blue"),
    ],
    [
      "two variants at once, in declaration order",
      `n := match c with | Green -> 1`,
      missing("Color", "Red, Blue"),
    ],
  ])("names what it leaves out of %s", (_, body, message) => {
    expect(inReducer(body)).toEqual([message]);
  });

  it("names the combinations a tuple's arms leave out", () => {
    expect(
      inReducer(
        `n := match (o, c) with | (Some(v), Red) -> v | (None, Red) -> 1 | (_, Green) -> 2`,
      ),
    ).toEqual([missing("Tuple(Option(Int), Color)", "(None, Blue), (Some(_), Blue)")]);
    expect(inReducer(`n := match (o, c) with | (Some(v), _) -> v`)).toEqual([
      missing("Tuple(Option(Int), Color)", "(None, _)"),
    ]);
  });

  it("names None before Some, as Option declares them", () => {
    expect(inReducer(`n := match (o, c) with | (_, Red) -> 1`)).toEqual([
      missing(
        "Tuple(Option(Int), Color)",
        "(None, Green), (None, Blue), (Some(_), Green), (Some(_), Blue)",
      ),
    ]);
  });

  it("names the first eight values it leaves out, and says there are others", () => {
    // No arm takes a tuple without a Red, and there are 2^20 of those.
    const width = 20;
    const scrutinee = `(${Array.from({ length: width }, () => "c").join(", ")})`;
    const arms = Array.from(
      { length: width },
      (_, i) =>
        `| (${Array.from({ length: width }, (_, j) => (j === i ? "Red" : "_")).join(", ")}) -> ${i}`,
    ).join(" ");
    const witness = (last: string) =>
      `(${[...Array.from({ length: width - 3 }, () => "Green"), last].join(", ")})`;
    const firstEight = ["Green", "Blue"]
      .flatMap((a) =>
        ["Green", "Blue"].flatMap((b) => ["Green", "Blue"].map((d) => `${a}, ${b}, ${d}`)),
      )
      .map(witness);
    expect(inReducer(`n := match ${scrutinee} with ${arms}`)).toEqual([
      missing(
        `Tuple(${Array.from({ length: width }, () => "Color").join(", ")})`,
        `${firstEight.join(", ")}, among others`,
      ),
    ]);
  });

  it("names the values it can decide beside an arm that hinges on an undecidable item", () => {
    expect(
      inReducer(`n := match (c, cs.fold({}, $2)) with | (Red, Green) -> 1 | (Green, _) -> 2`),
    ).toEqual([missing("Tuple(Color, ?)", "(Blue, _)")]);
  });

  it("reaches into a tuple nested in a tuple", () => {
    expect(
      inReducer(`n := match ((o, c), b) with | ((None, Blue), _) -> 2 | ((Some(v), _), _) -> v`),
    ).toEqual([
      missing("Tuple(Tuple(Option(Int), Color), Bool)", "((None, Red), _), ((None, Green), _)"),
    ]);
  });

  it.each([
    ["a fn body", `fn code(x: Color) -> Int = match x with | Red -> 1 | Green -> 2`],
    ["a let", `reducer r on=ui.click(B) do= let m = match c with | Red -> 1 | Green -> 2; n := m`],
    [
      "an expression fragment",
      `reducer r on=ui.click(B) do= ns := cs.map(match $1 with | Red -> 1 | Green -> 2)`,
    ],
    [
      "a match nested in an arm",
      `reducer r on=ui.click(B) do= n := match o with | Some(v) -> (match c with | Red -> v | Green -> v) | None -> 0`,
    ],
  ])("is reported in %s", (_, def) => {
    expect(diagnostics(def)).toEqual([missing("Color", "Blue")]);
  });
});

describe("a value match that covers its scrutinee's type", () => {
  it.each([
    ["every variant", `n := match c with | Red -> 1 | Green -> 2 | Blue -> 3`],
    ["a `_` after some variants", `n := match c with | Red -> 1 | _ -> 9`],
    ["a name pattern", `n := match c with | other -> 8`],
    ["an Option with both arms", `n := match o with | Some(v) -> v | None -> 0`],
    ["a Result with both arms", `n := match r with | Ok(v) -> v | Err(e) -> 0`],
    ["record payloads, binds unread", `n := match s with | Circle(_) -> 1 | Square(d) -> d.w`],
    ["a union payload bound whole", `n := match w with | Wrap(x) -> 1 | Bare -> 2`],
    [
      "a tuple's every combination",
      `n := match (o, c) with | (Some(v), _) -> v | (None, Red) -> 1 | (None, _) -> 0`,
    ],
    ["a tuple by `_`", `n := match (o, c) with | (Some(v), Red) -> v | _ -> 4`],
    ["a tuple bound whole", `n := match (o, k) with | pair -> 1`],
    [
      "a nested tuple",
      `n := match ((o, c), b) with | ((None, Blue), _) -> 2 | ((Some(v), _), _) -> v | ((None, _), _) -> 0`,
    ],
    ["a Bool by `_`", `n := match b with | _ -> 1`],
    ["an Int by a name pattern", `n := match k with | x -> x + 1`],
    ["a Text by `_`", `nm := match t with | _ -> "y"`],
    [
      "an Int in a tuple by a name pattern",
      `n := match (k, c) with | (x, Blue) -> x | (x, _) -> 0`,
    ],
    ["an expression fragment", `ns := cs.map(match $1 with | Red -> 1 | Green -> 2 | Blue -> 3)`],
  ])("checks clean with %s", (_, body) => {
    expect(inReducer(body)).toEqual([]);
  });
});

describe("the forms the rule leaves to another diagnostic or another construct", () => {
  it("reports a variant arm on a type with no variants as E0208 alone", () => {
    expect(
      inReducer(`n := match b with | True -> 1 | False -> 0`).map((d) => d.slice(0, 5)),
    ).toEqual(["E0208", "E0208"]);
    expect(inReducer(`n := match k with | Zero -> 1`).map((d) => d.slice(0, 5))).toEqual(["E0208"]);
  });

  it("reports a misspelt variant as E0209 alone", () => {
    expect(
      inReducer(`n := match c with | Red -> 1 | Grene -> 2`).map((d) => d.slice(0, 5)),
    ).toEqual(["E0209"]);
  });

  it("does not reach a statement match", () => {
    expect(inReducer(`match c with | Red -> n := 1 | Green -> n := 2`)).toEqual([]);
  });

  it("does not reach a tile match", () => {
    expect(
      diagnostics(`tile T = column(match c with | Red -> text("r") | Green -> text("g"))`),
    ).toEqual([]);
  });

  it("holds the result of a fold to its arms, whose type its accumulator decides", () => {
    expect(inReducer(`n := match cs.fold(c, $2) with | Red -> 1 | Green -> 2`)).toEqual([
      missing("Color", "Blue"),
    ]);
  });

  it.each([
    ["a scrutinee", `n := match cs.fold({}, $2) with | Red -> 1 | Green -> 2`],
    [
      "a tuple item",
      `n := match (cs.fold({}, $2), o) with | (Red, _) -> 1 | (Green, Some(v)) -> v`,
    ],
    ["the props of the tile that fired", `n := match $el.choice with | Red -> 1`],
  ])("leaves %s whose type is undecidable to the run", (_, body) => {
    expect(inReducer(body)).toEqual([]);
  });

  it("still reads the other columns of a tuple with an undecidable item", () => {
    expect(
      inReducer(
        `n := match (cs.fold({}, $2), o) with | (Red, _) -> 1 | (_, Some(v)) -> v | (_, None) -> 0`,
      ),
    ).toEqual([]);
    expect(
      inReducer(`n := match (cs.fold({}, $2), c) with | (_, Red) -> 1 | (_, Green) -> 2`),
    ).toEqual([missing("Tuple(?, Color)", "(_, Blue)")]);
  });
});

describe("a value match that no arm matches at run time", () => {
  it("panics, naming where the match is", async () => {
    const src = withReducer(DEFS, `n := match cs.fold({}, $2) with | Red -> 1`);
    const reducer = await loadReducer(src, "r");
    const { line, col } = posOf(src, "match cs.fold");
    const live = { c: { _tag: "Red" }, cs: [{ _tag: "Red" }, { _tag: "Blue" }], n: 0 };
    expect(() => reducer.apply(live, {})).toThrow(
      `No arm of the match at ${line}:${col} matches its value`,
    );
  });
});
