// Codegen reads the arguments a member's signature lists, so an extra one is dropped from the
// output and a missing one crashes the build.

import { describe, expect, it } from "vitest";
import { RECEIVER_MEMBERS, type Receiver } from "../src/stdlib-members.ts";
import { codesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const probe = (call: string): string =>
  withApp(`type Pick = Some(Int) | None
type Load = Ok(Int) | Err(Text)
fn probe(m: Map(Int, Int), s: Set(Int), xs: List(Int), o: Option(Int), r: Result(Int, Int), t: Text, i: Int, f: Float, b: Bool, tm: Time, d: Duration, by: Bytes, fl: File, pick: Pick, load: Load, rec: {n: Int}, own: {size: Int, push: Int, title: Text, show: Int}, p: {id: Int, name: Text}) = ${call}
tile App = column(text("x"))`);

const call = (recv: string, member: string, count: number): string =>
  `${recv}.${member}(${Array.from({ length: count }, () => "1").join(", ")})`;

const RECEIVES: Partial<Record<Receiver, string>> = {
  Map: "m",
  Set: "s",
  List: "xs",
  Option: "o",
  Result: "r",
  Text: "t",
  Int: "i",
  Float: "f",
  Time: "tm",
  Duration: "d",
};

// The members that take arguments, as stdlib.md writes their signatures. Any other takes none.
const TAKES: Partial<Record<Receiver, Record<string, number>>> = {
  Map: {
    has: 1,
    get: 1,
    "get-or": 2,
    insert: 2,
    remove: 1,
    update: 2,
    merge: 1,
    filter: 1,
    map: 1,
  },
  Set: { has: 1, add: 1, remove: 1, toggle: 1, union: 1, intersect: 1, diff: 1, filter: 1 },
  List: {
    get: 1,
    push: 1,
    prepend: 1,
    concat: 1,
    slice: 2,
    "sort-by": 1,
    map: 1,
    filter: 1,
    contains: 1,
    find: 1,
    fold: 2,
    join: 1,
    chunk: 1,
    zip: 1,
    "to-map": 1,
    "group-by": 1,
  },
  Option: { "get-or": 1, map: 1, "flat-map": 1, filter: 1, or: 1 },
  Result: { "get-or": 1, map: 1, "map-err": 1, "flat-map": 1, or: 1 },
  Text: { "starts-with": 1, "ends-with": 1, contains: 1, split: 1, replace: 2, slice: 2 },
  Int: { min: 1, max: 1, clamp: 2, pow: 1 },
  Float: { min: 1, max: 1, clamp: 2, pow: 1 },
  Time: { plus: 1, minus: 1, diff: 1, format: 1 },
};

const rows = Object.entries(RECEIVES).flatMap(([receiver, recv]) =>
  RECEIVER_MEMBERS[receiver as Receiver].map((member: string) => {
    const takes = TAKES[receiver as Receiver]?.[member] ?? 0;
    return { receiver, recv, member, takes, least: member === "slice" ? takes - 1 : takes };
  }),
);

describe("a member call is held to the count its signature has", () => {
  it.each(rows)("$receiver.$member takes $least to $takes", ({ recv, member, takes, least }) => {
    const refused = [0, 1, 2, 3].filter((n) =>
      codesOf(probe(call(recv, member, n))).includes("E0213"),
    );
    expect(refused).toEqual([0, 1, 2, 3].filter((n) => n < least || n > takes));
  });

  it.each(rows)("$receiver.$member written bare is the call with none", ({
    recv,
    member,
    least,
  }) => {
    expect(codesOf(probe(`${recv}.${member}`))).toEqual(least > 0 ? ["E0213"] : []);
  });

  it.each([
    ["one too many", 'xs.push(1, "a")', "expects 1 argument(s) but got 2"],
    ["one a member takes none of", "xs.reverse(1)", "expects 0 argument(s) but got 1"],
    ["one too few", "m.insert(1)", "expects 2 argument(s) but got 1"],
    ["none, written bare", "xs.push", "expects 1 argument(s) but got 0"],
    ["none for slice", "t.slice()", "expects 1 or 2 argument(s) but got 0"],
    ["none for slice, written bare", "t.slice", "expects 1 or 2 argument(s) but got 0"],
    ["three for slice", "xs.slice(0, 1, 2)", "expects 1 or 2 argument(s) but got 3"],
    ["a member of the Int a Duration is", "d.abs(1)", "expects 0 argument(s) but got 1"],
    ["a union read as an Option", "pick.or(None, None)", "expects 1 argument(s) but got 2"],
    ["a union read as a Result", "load.to-option(1)", "expects 0 argument(s) but got 1"],
    ["show, on a record", "rec.show(1)", "expects 0 argument(s) but got 1"],
    ["get-or with none, on a Map", "m.get-or()", "expects 2 argument(s) but got 0"],
    ["get-or with none, on an Option", "o.get-or()", "expects 1 argument(s) but got 0"],
    ["get-or with none, on a union", "pick.get-or()", "expects 1 argument(s) but got 0"],
  ])("reports %s once, at the call", (_what, written, count) => {
    const member = written.match(/\.([a-z-]+)/)?.[1];
    expect(pointedErrorsOf(probe(written))).toEqual([
      { code: "E0213", message: `Method ".${member}" ${count}`, text: written },
    ]);
  });

  it.each([
    ["b.show(1)"],
    ["by.show(1)"],
    ["fl.show(1)"],
  ])("holds the member every value has to its count: %s", (written) => {
    expect(codesOf(probe(written))).toEqual(["E0213"]);
  });

  it.each([
    ["p.copy(p)", "1 positional argument(s)"],
    ["p.copy()", "none"],
    ['p.copy({id: 2}, {name: "x"})', "2 positional argument(s)"],
  ])("refuses a copy given anything but its fields: %s", (written, got) => {
    expect(pointedErrorsOf(probe(written))).toEqual([
      {
        code: "E0213",
        message: `Method ".copy" takes the fields it replaces, as in .copy(done=true), but got ${got}`,
        text: written,
      },
    ]);
  });

  it.each(["p.copy(id=2)", 'p.copy(id=2, name="x")'])("accepts %s", (written) => {
    expect(codesOf(probe(written))).toEqual([]);
  });
});

describe("a call of a field", () => {
  const RECORD = "{size: Int, push: Int, title: Text, show: Int}";

  it.each([
    ["named like a member", "own.size(1)", RECORD],
    ["with the count that member takes", "own.push(1)", RECORD],
    ["with none", "own.size()", RECORD],
    ["named like no member", "own.title()", RECORD],
    ["of a File", "fl.size(1, 2)", "File"],
  ])("is one E0108: %s", (_what, written, type) => {
    const field = written.match(/\.([a-z]+)/)?.[1];
    expect(pointedErrorsOf(probe(written))).toEqual([
      {
        code: "E0108",
        message: `".${field}" is a field of "${type}", not a method — read it without parentheses`,
        text: written,
      },
    ]);
  });

  it.each(["own.size", "fl.size", "own.show()"])("accepts %s", (written) => {
    expect(codesOf(probe(written))).toEqual([]);
  });
});

describe("a receiver that is reported and has no type", () => {
  it.each([
    ["math.abs(i)", "E0103"],
    ["math.max(i, 1)", "E0103"],
    ["math.pow()", "E0103"],
    ["math.get(1, 2)", "E0103"],
    ["math.get-or(1, 2, 3)", "E0103"],
    ["math.copy(1)", "E0103"],
    ["nosuch(1).push(1, 2)", "E0116"],
    ["i.nosuch.push(1, 2)", "E0108"],
  ])("raises no count beside its own error: %s", (written, code) => {
    expect(codesOf(probe(written))).toEqual([code]);
  });
});

// `$el` is untyped, so any receiver that has the member may be the one it is read on.
describe("a receiver whose type is undecided", () => {
  const codes = (written: string): string[] =>
    codesOf(
      withApp(`slot shown : Text = ""
reducer go on=ui.click(_) do= shown := (${written}).show
tile B = button(text="go")
tile App = column(B)`),
    );

  it.each([
    "$el.x.get()",
    '$el.x.get("k")',
    "$el.x.get-or(0)",
    '$el.x.get-or("k", 0)',
    "$el.x.slice(1)",
    "$el.x.slice(1, 2)",
    "$el.x.remove(1)",
    // It may be a field.
    "$el.x.push",
  ])("accepts each count one of them takes: %s", (written) => {
    expect(codes(written)).toEqual([]);
  });

  it.each([
    "$el.x.push(1, 2)",
    "$el.x.push()",
    "$el.x.size(1)",
    "$el.x.slice()",
    "$el.x.slice(1, 2, 3)",
    "$el.x.get-or(1, 2, 3)",
    "$el.x.get(1, 2)",
  ])("refuses a count none of them takes: %s", (written) => {
    expect(codes(written)).toEqual(["E0213"]);
  });
});
