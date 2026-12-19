import { describe, expect, it } from "vitest";
import { type Located, locatedOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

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
slot sink : Text = ""`;

/** What `check` reports for `defs` over {@link DECLS} plus a reducer that runs `body`. */
const reported = (body: string, defs = ""): Located[] =>
  locatedOf(withReducer(`${DECLS}\n${defs}`, body));

describe("a bare .get on a Map or a List is the E0213 that .get() is there", () => {
  it.each([
    ["m.get", "m.get()", "a Map slot"],
    ["xs.get", "xs.get()", "a List slot"],
    ["d.get", "d.get()", "an alias of a Map"],
    ["row.get", "row.get()", "an alias of a List"],
    ["b.inner.get", "b.inner.get()", "a record field holding a Map"],
    ["h.inner.get", "h.inner.get()", "a generic field resolved to a List"],
    ["(let q = m in q.get)", "(let q = m in q.get())", "a let bound to a Map"],
    ["(let q = xs in q.get)", "(let q = xs in q.get())", "a let bound to a List"],
    ["ms.map($1.get)", "ms.map($1.get())", "a fragment's $1 that is a Map"],
  ])("%s, as %s, on %s", (bare, called) => {
    const want = reported(`sink := (${called}).show`);
    expect(want.map((e) => e.code)).toEqual(["E0213"]);
    expect(reported(`sink := (${bare}).show`)).toEqual(want);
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
    ["$el.x.get", "a receiver whose type is not decided"],
  ])("%s, on %s, passes", (bare) => {
    expect(reported(`sink := (${bare}).show`)).toEqual([]);
  });

  it("on a union that reads as neither, it is the E0108 alone", () => {
    expect(reported("sink := (hl.get).show").map((e) => e.code)).toEqual(["E0108"]);
  });
});
