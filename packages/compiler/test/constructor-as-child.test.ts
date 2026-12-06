import { describe, expect, it } from "vitest";
import { pointedErrorsOf, valueAsChildLead, valueInPlaceMessage } from "./helpers/diagnostics.ts";

const program = (home: string, extra = "") => `tile Home = ${home}
tile Header = text("h")
slot c : Bool = true
slot xs : List(Int) = [1, 2]
type Shape = Circle | Sized(Int)
slot shape : Shape = Circle
slot mode : Light | Dark = Light
app R
    caps   = []
    routes = {"/" -> Home, "/404" -> Home}
    init   = []
${extra}`;

// The container's message goes on with advice for a `let`; only the part before it is pinned here.
const inContainer = (builtin: string) => expect.stringContaining(valueAsChildLead(builtin));

const TILE_LOADING = `type Phase = Loading | Done\ntile Loading = spinner()\n`;

describe("a variant constructor written where a tile is expected", () => {
  it.each([
    ["None", `column(text("a"), None)`, "None)"],
    ["Some, applied", `column(text("a"), Some(1))`, "Some(1))"],
    ["Ok, applied", `column(Ok(1), text("a"))`, `Ok(1), text("a"))`],
    ["Err, applied", `row(Err("x"))`, `Err("x"))`],
    ["a program type's tag", `column(text("a"), Circle)`, "Circle)"],
    ["a program type's tag, applied", `column(text("a"), Sized(2))`, "Sized(2))"],
    ["a standard-library union's tag, applied", `column(Text("a"))`, `Text("a"))`],
    ["a standard-library union's tag", `column(text("a"), Empty)`, "Empty)"],
    ["a tag of a union written as a slot's type", "column(Light)", "Light)"],
  ])("is E0128 at the value in a container: %s", (_, home, text) => {
    const builtin = home.slice(0, home.indexOf("("));
    expect(pointedErrorsOf(program(home))).toEqual([
      { code: "E0128", message: inContainer(builtin), text },
    ]);
  });

  it.each([
    ["a when", `column(when(c, None), text("end"))`, `None), text("end"))`, "a `when` arm"],
    ["an if", "column(if c then Header else Some(1))", "Some(1))", "an `if` arm"],
    ["a for", "column(for x in xs Circle)", "Circle)", "a `for` arm"],
    [
      "a match",
      "match shape with | Circle -> Sized(1) | Sized(n) -> Header",
      "Sized(1) | Sized(n) -> Header",
      "a `match` arm",
    ],
    ["a tile's body", "None", "None", "a tile's body"],
  ])("is E0128 at the value in %s", (_, home, text, place) => {
    expect(pointedErrorsOf(program(home))).toEqual([
      { code: "E0128", message: valueInPlaceMessage(place), text },
    ]);
  });

  it("is E0128 at the value written as a tile-test's expect", () => {
    const src = program("Header", "test t = tile-test Header given={slots:{}} expect=None\n");
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0128", message: valueInPlaceMessage("a tile-test's `expect`"), text: "None" },
    ]);
  });

  it("checks nothing written on the value", () => {
    const home = "column(Some(nope) {id: nope}, when(c, Sized(nope)))";
    expect(pointedErrorsOf(program(home))).toEqual([
      {
        code: "E0128",
        message: inContainer("column"),
        text: "Some(nope) {id: nope}, when(c, Sized(nope)))",
      },
      { code: "E0128", message: valueInPlaceMessage("a `when` arm"), text: "Sized(nope)))" },
    ]);
  });

  // A loop variable named like a tag is that variable inside its loop only: outside it no value
  // has the name, so the tag is the constructor there, as a builtin's name is the builtin.
  it.each([
    [
      "after the loop, in a container",
      `column(for Circle in xs text("a"), Circle)`,
      "Circle)",
      inContainer("column"),
    ],
    [
      "after the loop, in an arm",
      `column(for Circle in xs text("a"), when(c, Circle))`,
      "Circle))",
      valueInPlaceMessage("a `when` arm"),
    ],
    [
      "before the loop, in an arm",
      `column(when(c, Circle), for Circle in xs text("a"))`,
      `Circle), for Circle in xs text("a"))`,
      valueInPlaceMessage("a `when` arm"),
    ],
  ])("is the constructor where a loop variable of its name is out of scope: %s", (_, home, text, message) => {
    expect(pointedErrorsOf(program(home))).toEqual([{ code: "E0128", message, text }]);
  });

  it("is the program's tile when a tile has the tag's name", () => {
    const src = program("column(Loading, when(c, Loading))", TILE_LOADING);
    expect(pointedErrorsOf(src)).toEqual([]);
  });

  it("is the program's tile when a tile has the tag's name, applied", () => {
    const src = program("column(Loading(1))", TILE_LOADING);
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0213",
        message: `Tile "Loading" expects 0 argument(s) but got 1`,
        text: "Loading(1))",
      },
    ]);
  });
});

describe("a capitalised name that is neither a tile nor a constructor", () => {
  it("is E0105 at the name, applied in a container", () => {
    expect(pointedErrorsOf(program(`column(text("a"), Sizd(2))`))).toEqual([
      { code: "E0105", message: `Reference to undefined tile "Sizd"`, text: "Sizd(2))" },
    ]);
  });
});

describe("a variant tag where a tile is named alone", () => {
  it.each([
    [
      "a tile-test's target",
      "test t = tile-test None given={slots:{}} expect=Header",
      "test t = tile-test None given={slots:{}} expect=Header",
    ],
    [
      "a test event's target",
      "test t = reducer-test go given={slots:{}, event: {type: ui.click, target: None}} expect={slots:{}}",
      "None}} expect={slots:{}}",
    ],
  ])("is E0105, naming no tile: %s", (_, test, text) => {
    const extra = `reducer go on=ui.click(Header) do= c := false\n${test}\n`;
    expect(pointedErrorsOf(program("Header", extra))).toEqual([
      { code: "E0105", message: `Reference to undefined tile "None"`, text },
    ]);
  });
});
