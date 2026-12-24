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
