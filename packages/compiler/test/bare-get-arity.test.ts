import { readFileSync } from "node:fs";
import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { type Located, locatedOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { respelled, withApp, withReducer, withRoot } from "./helpers/programs.ts";

const DECLS = `type Dict = Map(Text, Int)
type Row = List(Int)
type Box = {inner: Map(Text, Int)}
type Holder(T) = {inner: T}
type Pick = Some(Int) | None
type Health = Ok | Degraded | Down
type G = {get: Int}
slot m : Map(Text, Int) = {"a": 1}
slot xs : List(Int) = [1, 2]
slot ms : List(Map(Text, Int)) = [{"a": 1}]
slot d : Dict = {"a": 1}
slot row : Row = [1]
slot b : Box = {inner: {"a": 1}}
slot h : Holder(List(Int)) = {inner: [3]}
slot o : Option(Int) = Some(1)
slot res : Result(Int, Text) = Ok(1)
slot p : Pick = Some(1)
slot hl : Health = Ok
slot g : G = {get: 7}
slot lo : List(Option(Int)) = [Some(1)]
slot v : Option(Int) = None
slot sink : Text = ""`;

/** What `check` reports for `defs` over {@link DECLS} plus a reducer that runs `body`. */
const reported = (body: string, defs = ""): Located[] =>
  locatedOf(withReducer(`${DECLS}\n${defs}`, body));

/** E0213's message for a `.get` given no argument on a receiver that is a `Map` or a `List`. */
const noArgumentMessage = (receiver: "Map" | "List"): string =>
  `Method ".get" on "${receiver}" expects 1 argument (${receiver === "Map" ? "key" : "index"}) ` +
  'but got 0 — ".get" with no arguments is the "Option" / "Result" reading';

describe("a bare .get on a Map or a List is the E0213 that .get() is there", () => {
  it.each([
    ["m.get", "m.get()", "a Map slot", "Map"],
    ["xs.get", "xs.get()", "a List slot", "List"],
    ["d.get", "d.get()", "an alias of a Map", "Map"],
    ["row.get", "row.get()", "an alias of a List", "List"],
    ["b.inner.get", "b.inner.get()", "a record field holding a Map", "Map"],
    ["h.inner.get", "h.inner.get()", "a generic field resolved to a List", "List"],
    ["(let q = m in q.get)", "(let q = m in q.get())", "a let bound to a Map", "Map"],
    ["(let q = xs in q.get)", "(let q = xs in q.get())", "a let bound to a List", "List"],
    // `ms` is a List of Maps, so a `$1` read as `ms` itself would be the List's count instead.
    ["ms.map($1.get)", "ms.map($1.get())", "a fragment's $1 that is a Map", "Map"],
  ] as const)("%s, as %s, on %s", (bare, called, _what, receiver) => {
    const want = reported(`sink := (${called}).show`);
    expect(want.map((e) => e.message)).toEqual([noArgumentMessage(receiver)]);
    expect(reported(`sink := (${bare}).show`)).toEqual(want);
  });

  // `v` is an `Option(Int)`, so these are held to a declared type rather than read by `.show`.
  it.each([
    ["v := m.get", "v := m.get()", "Map"],
    ["v := xs.get", "v := xs.get()", "List"],
  ] as const)("%s into an Option slot, as %s", (bare, called, receiver) => {
    const want = reported(called);
    expect(want.map((e) => e.message)).toEqual([noArgumentMessage(receiver)]);
    expect(reported(bare)).toEqual(want);
  });

  it.each([
    ["a tile's body", (get: string) => withRoot(`text((m.${get}).show)`, DECLS)],
    [
      "a tile's Map input",
      (get: string) =>
        withApp(
          `${DECLS}\ntile Shown in=Map(Text, Int) = text(($1.${get}).show)\ntile App = Shown(m)`,
        ),
    ],
  ])("in %s, as .get()", (_where, program) => {
    const want = locatedOf(program("get()"));
    expect(want.map((e) => e.message)).toEqual([noArgumentMessage("Map")]);
    expect(locatedOf(program("get"))).toEqual(want);
  });

  it("on a fn parameter of a Map type", () => {
    const fn = (get: string) => `fn first(v: Map(Text, Int)) -> Text = v.${get}.show`;
    const want = reported("sink := first(m)", fn("get()"));
    expect(want.map((e) => e.code)).toEqual(["E0213"]);
    expect(reported("sink := first(m)", fn("get"))).toEqual(want);
  });
});

describe("a bare .get that reads a payload or a field is unchanged", () => {
  it.each([
    ["o.get", "an Option"],
    ["res.get", "a Result"],
    ["p.get", "a union that reads as an Option"],
    ["g.get", "a record whose field is named get"],
    ["lo.fold({}, $2).get", "a receiver whose type is not decided"],
    ["lo.map($1.get)", "a fragment's $1 that is an Option"],
  ])("%s, on %s, passes", (bare) => {
    expect(reported(`sink := (${bare}).show`)).toEqual([]);
  });

  it("on a union that reads as neither, it is the E0108 alone", () => {
    expect(reported("sink := (hl.get).show").map((e) => e.code)).toEqual(["E0108"]);
  });
});

describe("the example's bare .get", () => {
  const EXAMPLE = readFileSync(feature("418-get-reads-by-receiver"), "utf8");

  it("is clean as written, each .get on a Map or a List given its key or index", () => {
    expect(pointedDiagnosticsOf(EXAMPLE)).toEqual([]);
  });

  it("is E0213 alone where a Map's .get is written without its key", () => {
    const wrong = respelled(EXAMPLE, `scores.get("z")`, "scores.get");
    expect(pointedDiagnosticsOf(wrong)).toEqual([
      { code: "E0213", message: noArgumentMessage("Map"), text: "scores.get" },
    ]);
  });
});
