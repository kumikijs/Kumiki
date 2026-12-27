import { describe, expect, it } from "vitest";
import { codesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp, withReducer } from "./helpers/programs.ts";

const TYPES = `type Color = Red | Green | Blue
type W     = Wrap(Color) | Empty
type P     = Both(Color, Int) | Neither
type Two   = Pair(Color, Color) | Zero
slot w : W = Empty
slot p : P = Neither
slot n : Int = 0`;

const message = (name: string, renamed: string, bind = "c"): string =>
  `"${name}" is a bind here, not a variant: it takes any payload, and a read of "${name}" is the ` +
  `variant, not what it took. Bind a lowercase name, and match that name to tell its variants ` +
  `apart: \`${renamed}\`, then \`match ${bind} with | … -> …\``;

const inFn = (match: string, result = "Int"): string =>
  withApp(`${TYPES}\nfn f(w: W, p: P, t: Two, o: Option(Color), c: Color) -> ${result} = ${match}
tile App = column(text(n.show))`);

/** Each report with the pattern or bind it points at, which ends where the arm's `->` begins. */
const reports = (src: string) =>
  pointedErrorsOf(src).map((e) => [e.code, e.message, e.text.split(" ->")[0]]);

describe("a capitalised payload bind is E0130 at its pattern", () => {
  it.each([
    {
      as: "a variant of the payload's type",
      match: "match w with | Wrap(Red) -> 1 | Empty -> 0",
      pattern: "Wrap(Red)",
      expected: message("Red", "Wrap(c)"),
    },
    {
      as: "no variant at all",
      match: "match w with | Wrap(Rde) -> 1 | Empty -> 0",
      pattern: "Wrap(Rde)",
      expected: message("Rde", "Wrap(c)"),
    },
    {
      as: "a standard library variant",
      match: "match o with | Some(None) -> 1 | None -> 0",
      pattern: "Some(None)",
      expected: message("None", "Some(c)"),
    },
    {
      as: "one of two binds",
      match: "match p with | Both(Red, k) -> k | Neither -> 0",
      pattern: "Both(Red, k)",
      expected: message("Red", "Both(c, k)"),
    },
    {
      as: "one of two binds, the other taking the name the hint would",
      match: "match p with | Both(Red, c) -> c | Neither -> 0",
      pattern: "Both(Red, c)",
      expected: message("Red", "Both(payload, c)", "payload"),
    },
    {
      as: "the same variant twice",
      match: "match t with | Pair(Red, Red) -> 1 | _ -> 0",
      pattern: "Pair(Red, Red)",
      expected: message("Red", "Pair(c, _)"),
    },
  ])("named as $as, once", ({ match, pattern, expected }) => {
    expect(reports(inFn(match))).toEqual([["E0130", expected, pattern]]);
  });

  it("is reported for each name, in a tuple's items too", () => {
    const src = inFn(
      "match (t, w) with | (Pair(Red, Blue), Wrap(Green)) -> 1 | (Zero, Wrap(_)) -> 1 | _ -> 0",
    );
    expect(reports(src)).toEqual([
      ["E0130", message("Red", "Pair(c, _)"), "Pair(Red, Blue), Wrap(Green))"],
      ["E0130", message("Blue", "Pair(_, c)"), "Pair(Red, Blue), Wrap(Green))"],
      ["E0130", message("Green", "Wrap(c)"), "Wrap(Green))"],
    ]);
  });

  it.each([
    [
      "a statement match",
      withReducer(TYPES, "match w with | Wrap(Red) -> n := 1 | Empty -> n := 0"),
    ],
    [
      "a tile match",
      withApp(
        `${TYPES}\ntile App = column(match w with | Wrap(Red) -> text("r") | _ -> text("o"))`,
      ),
    ],
    [
      "an arm that reads the name",
      inFn("match w with | Wrap(Red) -> Red | Empty -> Blue", "Color"),
    ],
  ])("is the only report in %s", (_, src) => {
    expect(codesOf(src)).toEqual(["E0130"]);
  });

  it.each([
    ["a lowercase bind", "match w with | Wrap(red) -> 1 | Empty -> 0"],
    ["`_`", "match w with | Wrap(_) -> 1 | Empty -> 0"],
    [
      "a match on the bind",
      "match w with | Wrap(c) -> (match c with | Red -> 1 | _ -> 2) | Empty -> 0",
    ],
    ["a variant that is a tuple's item", "match (o, w) with | (None, Empty) -> 1 | _ -> 0"],
    ["a variant that is the whole pattern", "match c with | Red -> 1 | _ -> 0"],
  ])("leaves %s", (_, match) => {
    expect(codesOf(inFn(match))).toEqual([]);
  });
});

describe("a capitalised bind of an effect's outcome is E0130 at the bind", () => {
  const on = (trigger: string): string =>
    withApp(
      `slot n : Int = 0
effect load cap=storage.read in=Text out=Result(Option(Text), Text) map-request={key: $1, decode: Decoder.Json(Text)}
reducer loaded on=${trigger} do= n := 1
tile App = column(text(n.show))`,
      { caps: "storage.read" },
    );

  it.each([
    ["load.ok(None, _)", "None", "load.ok(c, _)", "None, _) do= n := 1"],
    ["load.ok(_, Late)", "Late", "load.ok(_, c)", "Late) do= n := 1"],
    ["load.err(Quota, key)", "Quota", "load.err(c, key)", "Quota, key) do= n := 1"],
    ["load.ok(None, None)", "None", "load.ok(c, _)", "None, None) do= n := 1"],
  ])("%s, once", (trigger, name, renamed, text) => {
    expect(pointedErrorsOf(on(trigger))).toEqual([
      { code: "E0130", message: message(name, renamed), text },
    ]);
  });

  it("leaves the binds a trigger names in lowercase", () => {
    expect(codesOf(on("load.ok($v, late)"))).toEqual([]);
  });
});

describe("a capitalised name of a value the program declares is E0130 where it is declared", () => {
  const named = (name: string, what: string): string =>
    `"${name}" starts with a capital letter, so a read of it is the variant "${name}" and not the ${what}. ` +
    "Start the name with a lowercase letter";
  const uncallable = (name: string): string =>
    `"${name}" starts with a capital letter, so a call to it is the variant "${name}" and not the fn. ` +
    "Start the name with a lowercase letter";

  const SLOTS = "slot n : Int = 0\nslot xs : List(Int) = [1, 2]\nslot c : Color = Blue";
  const UNION = "type Color = Red | Blue\ntype Rgb = Mix(Int) | Plain";
  const inTile = (tile: string, decls = ""): string =>
    withApp(`${UNION}\n${SLOTS}\n${decls}\ntile App = column(${tile})`);
  const inReducer = (body: string): string => withReducer(`${UNION}\n${SLOTS}`, body);
  const inTest = (clauses: string): string =>
    `${withReducer(`${UNION}\n${SLOTS}`, "n := n + 1")}
test counts =
    property-test
        ${clauses}`;

  // `Red` is a tag of `Color` and `Mix` one of `Rgb`; `Total` is no tag. Each program reads the name.
  it.each([
    {
      at: "a fn's parameter, read as a tag",
      src: inTile("text(f(5).show)", "fn f(Red: Int) -> Int = Red + 1"),
      expected: [named("Red", "parameter"), "Red: Int) -> Int = Red + 1"],
    },
    {
      at: "a fn's parameter, returned as a tag",
      src: inTile("text(f(5).show)", "fn f(Red: Int) -> Color = Red"),
      expected: [named("Red", "parameter"), "Red: Int) -> Color = Red"],
    },
    {
      at: "a fn's parameter, no tag",
      src: inTile("text(f(5).show)", "fn f(Total: Int) -> Int = Total * Total"),
      expected: [named("Total", "parameter"), "Total: Int) -> Int = Total * Total"],
    },
    {
      at: "a let expression, a tag",
      src: inTile("text((let Red = 1 in Red + 1).show)"),
      expected: [named("Red", "`let`"), "Red = 1 in Red + 1).show))"],
    },
    {
      at: "a let expression, a built-in tag",
      src: inTile("text((let Some = 1 in Some).show)"),
      expected: [named("Some", "`let`"), "Some = 1 in Some).show))"],
    },
    {
      at: "a let expression, no tag",
      src: inTile("text((let Total = 1 in Total.show))"),
      expected: [named("Total", "`let`"), "Total = 1 in Total.show)))"],
    },
    {
      at: "a let statement, a tag",
      src: inReducer("let Red = 1\n        n := Red"),
      expected: [named("Red", "`let`"), "Red = 1"],
    },
    {
      at: "a let statement, no tag",
      src: inReducer("let Total = 1\n        n := Total + Total"),
      expected: [named("Total", "`let`"), "Total = 1"],
    },
    {
      at: "a tile's for, a tag",
      src: inTile("for Red in xs text(Red.show)"),
      expected: [named("Red", "`for` variable"), "Red in xs text(Red.show))"],
    },
    {
      at: "a tile's for, no tag",
      src: inTile("for Item in xs text(Item.show)"),
      expected: [named("Item", "`for` variable"), "Item in xs text(Item.show))"],
    },
    {
      at: "a reducer's for, no tag",
      src: inReducer("for Item in xs n := Item"),
      expected: [named("Item", "`for` variable"), "Item in xs n := Item"],
    },
    {
      at: "a slot, a tag",
      src: inTile(
        "text(Red.show), text((match c with | Red -> 1 | _ -> 0).show)",
        "slot Red : Int = 0",
      ),
      expected: [named("Red", "slot"), "slot Red : Int = 0"],
    },
    {
      at: "a slot, no tag",
      src: inTile("text(Total.show), input(bind=Total)", 'slot Total : Text = ""'),
      expected: [named("Total", "slot"), 'slot Total : Text = ""'],
    },
    {
      at: "a fn, a tag",
      src: inTile("text((Mix(1) + 1).show)", "fn Mix(x: Int) -> Int = x"),
      expected: [uncallable("Mix"), "fn Mix(x: Int) -> Int = x"],
    },
    {
      at: "a fn, no tag",
      src: inTile("text((Total() + Total()).show)", "fn Total() -> Int = 1"),
      expected: [uncallable("Total"), "fn Total() -> Int = 1"],
    },
    {
      at: "a property test's for-all name",
      src: inTest(
        "for-all = {Total: Int}\n        given = {slots: {n: Total}, event: {type: ui.click, target: B}}\n        invariant = Total == Total",
      ),
      expected: [named("Total", "`for-all` name"), "Total: Int}"],
    },
  ])("$at", ({ src, expected }) => {
    expect(pointedErrorsOf(src).map((e) => [e.code, e.message, e.text])).toEqual([
      ["E0130", ...expected],
    ]);
  });

  it("is reported beside a read of a tag no declaration there has", () => {
    const src = inTile("text(f(5).show), text(Total.show)", "fn f(Total: Int) -> Int = Total");
    expect(codesOf(src)).toEqual(["E0130", "E0116"]);
  });

  it("leaves an effect, a reducer and a tile, which no expression reads", () => {
    const src = withApp(
      `slot n : Int = 0
effect Log cap=storage.write in=Text out=Result(Unit, Text) map-request={key: "k", value: $1}
reducer Bump on=ui.click(Btn) do= n := n + 1
        emit Log("x")
tile Btn = button(text="go")
tile App = column(Btn, text(n.show))`,
      { caps: "storage.write" },
    );
    expect(codesOf(src)).toEqual([]);
  });
});
