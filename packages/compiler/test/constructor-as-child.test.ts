import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";

const program = (home: string, extra = "") => `tile Home = ${home}
tile Header = text("h")
slot c : Bool = true
slot xs : List(Int) = [1, 2]
type Shape = Circle | Sized(Int)
slot shape : Shape = Circle
app R
    caps   = []
    routes = {"/" -> Home, "/404" -> Home}
    init   = []
${extra}`;

// The container's form ends in advice for a `let`, which is not this rule's to pin.
const inContainer = (builtin: string) =>
  expect.stringMatching(
    new RegExp(
      `^A value is not a tile: ${builtin} renders a positional argument only when it is a tile, so this one renders nothing\\. Show the value with a tile — \`text\\(…\\)\``,
    ),
  );

const placed = (place: string) =>
  `A value is not a tile: ${place} has to be a tile. Show the value with a tile — \`text(…)\``;

describe("a variant constructor written where a tile is expected", () => {
  it.each([
    ["None", `column(text("a"), None)`, "None)"],
    ["Some, applied", `column(text("a"), Some(1))`, "Some(1))"],
    ["Ok, applied", `column(Ok(1), text("a"))`, `Ok(1), text("a"))`],
    ["Err, applied", `row(Err("x"))`, `Err("x"))`],
    ["a program type's tag", `column(text("a"), Circle)`, "Circle)"],
    ["a program type's tag, applied", `column(text("a"), Sized(2))`, "Sized(2))"],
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
      { code: "E0128", message: placed(place), text },
    ]);
  });

  it("is E0128 at the value written as a tile-test's expect", () => {
    const src = program("Header", "test t = tile-test Header given={slots:{}} expect=None\n");
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0128", message: placed("a tile-test's `expect`"), text: "None" },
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
      { code: "E0128", message: placed("a `when` arm"), text: "Sized(nope)))" },
    ]);
  });

  it("is the program's tile when a tile has the tag's name", () => {
    const src = program(
      "column(Loading, when(c, Loading))",
      "type Phase = Loading | Done\ntile Loading = spinner()\n",
    );
    expect(pointedErrorsOf(src)).toEqual([]);
  });
});

describe("a capitalised name that is neither a tile nor a constructor", () => {
  it.each([
    ["in a container", `column(text("a"), Circel)`, "Circel)"],
    ["applied, in a container", `column(text("a"), Sizd(2))`, "Sizd(2))"],
    ["in a when", "column(when(c, Circel))", "Circel))"],
    ["as a tile's body", "Circel", "Circel"],
  ])("is E0105 at the name: %s", (_, home, text) => {
    const name = text.match(/^[A-Za-z]+/)?.[0];
    expect(pointedErrorsOf(program(home))).toEqual([
      { code: "E0105", message: `Reference to undefined tile "${name}"`, text },
    ]);
  });
});
