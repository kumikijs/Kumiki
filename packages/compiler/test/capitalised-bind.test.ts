import { describe, expect, it } from "vitest";
import { codesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp, withReducer } from "./helpers/programs.ts";

const TYPES = `type Color = Red | Green | Blue
type W     = Wrap(Color) | Empty
type P     = Both(Color, Int) | Neither
slot w : W = Empty
slot p : P = Neither
slot n : Int = 0`;

const message = (name: string): string =>
  `"${name}" is a bind here, not a variant: it takes any payload, and a read of "${name}" is ` +
  `the variant, not what it took. Bind a lowercase name and match that — match x with | ${name} -> …`;

const inFn = (match: string): string =>
  withApp(`${TYPES}\nfn f(w: W, p: P, o: Option(Color)) -> Int = ${match}
tile App = column(text(n.show))`);

const summary = (src: string) =>
  pointedErrorsOf(src).map((e) => [e.code, e.message, e.text.split(" ->")[0]]);

describe("a capitalised payload bind is E0130 at its pattern", () => {
  it.each([
    ["a variant of the payload's type", "match w with | Wrap(Red) -> 1 | Empty -> 0", "Red"],
    ["no variant at all", "match w with | Wrap(Rde) -> 1 | Empty -> 0", "Rde"],
    ["a standard library variant", "match o with | Some(None) -> 1 | None -> 0", "None"],
    ["one of two binds", "match p with | Both(Red, k) -> k | Neither -> 0", "Red"],
  ])("named as %s", (_, match, name) => {
    const pattern = /\| (\w+\([^)]*\)) ->/.exec(match)?.[1];
    expect(summary(inFn(match))).toEqual([["E0130", message(name), pattern]]);
  });

  it("is reported for each bind, in a tuple's items too", () => {
    const src = inFn(
      "match (w, p) with | (Wrap(Red), Both(Blue, k)) -> k | (_, Both(_, _)) -> 1 | _ -> 0",
    );
    expect(summary(src)).toEqual([
      ["E0130", message("Red"), "Wrap(Red), Both(Blue, k))"],
      ["E0130", message("Blue"), "Both(Blue, k))"],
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
  ])("is reported in %s", (_, src) => {
    expect(codesOf(src)).toEqual(["E0130"]);
  });

  it("leaves a lowercase bind, `_` and a variant standing as a pattern of its own", () => {
    for (const match of [
      "match w with | Wrap(red) -> 1 | Empty -> 0",
      "match w with | Wrap(_) -> 1 | Empty -> 0",
      "match w with | Wrap(c) -> (match c with | Red -> 1 | _ -> 2) | Empty -> 0",
      "match (o, w) with | (None, Empty) -> 1 | _ -> 0",
    ]) {
      expect(codesOf(inFn(match)), match).toEqual([]);
    }
  });
});

describe("a capitalised bind of an effect's outcome is E0130 at the bind", () => {
  const onLoad = (binds: string): string =>
    withApp(
      `slot n : Int = 0
effect load cap=storage.read in=Text out=Result(Option(Text), Text) map-request={key: $1, decode: Decoder.Json(Text)}
reducer loaded on=load.ok(${binds}) do= n := 1
tile App = column(text(n.show))`,
      { caps: "storage.read" },
    );

  it.each([
    ["None, _", "None, _) do= n := 1"],
    ["_, Late", "Late) do= n := 1"],
  ])("load.ok(%s)", (binds, text) => {
    const name = text.split(/\W/)[0] as string;
    expect(pointedErrorsOf(onLoad(binds))).toEqual([
      { code: "E0130", message: message(name), text },
    ]);
  });

  it("leaves the binds a trigger names in lowercase", () => {
    expect(codesOf(onLoad("$v, late"))).toEqual([]);
  });
});
