import { describe, expect, it } from "vitest";
import { summariesOf } from "./helpers/diagnostics.ts";
import { loadReducer } from "./helpers/module.ts";
import { withReducer } from "./helpers/programs.ts";

const PICK = "type Pick = Some(Int) | None";
const OUTCOME = "type Outcome = Ok(Int) | Err(Text)";
const MAYBE = "type Maybe(T) = Some(T) | None";
const RES = "type Res(T, E) = Ok(T) | Err(E)";
const BAG = "type Bag(T) = Some(List(T)) | None";
const FNS = `fn inc(n: Int) -> Int = n + 1\nfn wrap(n: Int) -> Option(Int) = Some(n)`;

const some = (v: unknown) => ({ _tag: "Some", _0: v });

/** `decl` and slots `v` and `res`, both of `type` and starting at `held`, with `res := rhs`. */
const program = (decl: string, type: string, held: string, rhs: string) =>
  withReducer(
    `${decl}\n${FNS}\nslot v : ${type} = ${held}\nslot res : ${type} = ${held}`,
    `res := ${rhs}`,
  );

describe("a fragment's answer over a program's own union that reads as an Option or a Result", () => {
  // The same fragment over the Option of the payload's type is the reference.
  it.each([
    { what: "an Int", decl: PICK, type: "Pick", held: "Some(1)", rhs: "v.filter($1 + 1)" },
    { what: "an Int from a fn", decl: PICK, type: "Pick", held: "Some(1)", rhs: "v.filter(inc)" },
    {
      what: "a Text",
      decl: MAYBE,
      type: "Maybe(Int)",
      held: "Some(1)",
      rhs: "v.filter($1.show)",
    },
  ])("holds a filter predicate to a Bool as over the Option, so $what is reported: `$rhs`", ({
    decl,
    type,
    held,
    rhs,
  }) => {
    const onReference = summariesOf(program("", "Option(Int)", "None", rhs));
    expect(onReference).not.toEqual([]);
    expect(summariesOf(program(decl, type, held, rhs))).toEqual(onReference);
  });

  it.each([
    { decl: PICK, type: "Pick", rhs: "v.filter($1 > 0)" },
    { decl: MAYBE, type: "Maybe(Int)", rhs: 'v.filter($1.show == "1")' },
  ])("passes a filter predicate that answers a Bool: `$rhs`", ({ decl, type, rhs }) => {
    expect(summariesOf(program(decl, type, "Some(1)", rhs))).toEqual([]);
  });

  // On its None / Err, flat-map hands the receiver back as it is, so a fragment that answered an
  // Option or a Result would leave the result holding either.
  it.each([
    { decl: PICK, type: "Pick", held: "Some(1)", rhs: "v.flat-map(Some($1 + 1))", want: [] },
    { decl: PICK, type: "Pick", held: "Some(1)", rhs: "v.flat-map(None)", want: [] },
    {
      decl: PICK,
      type: "Pick",
      held: "Some(1)",
      rhs: "v.flat-map(if $1 > 0 then Some($1) else None)",
      want: [],
    },
    {
      decl: PICK,
      type: "Pick",
      held: "Some(1)",
      rhs: "v.flat-map($1 + 1)",
      want: ["E0201 Expected Pick but got Int"],
    },
    {
      decl: PICK,
      type: "Pick",
      held: "Some(1)",
      rhs: "v.flat-map(wrap($1))",
      want: ["E0201 Expected Pick but got Option(Int)"],
    },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", rhs: "v.flat-map(Ok($1 + 1))", want: [] },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", rhs: 'v.flat-map(Err("no"))', want: [] },
    {
      decl: OUTCOME,
      type: "Outcome",
      held: "Ok(1)",
      rhs: "v.flat-map($1.show)",
      want: ["E0201 Expected Outcome but got Text"],
    },
    {
      decl: MAYBE,
      type: "Maybe(Int)",
      held: "Some(1)",
      rhs: "v.flat-map(Some($1.show))",
      want: [],
    },
    { decl: MAYBE, type: "Maybe(Int)", held: "Some(1)", rhs: "v.flat-map(None)", want: [] },
    {
      decl: MAYBE,
      type: "Maybe(Int)",
      held: "Some(1)",
      rhs: "v.flat-map($1)",
      want: ["E0201 Expected Maybe(?) but got Int"],
    },
    {
      decl: RES,
      type: "Res(Int, Text)",
      held: "Ok(1)",
      rhs: "v.flat-map(Ok($1.show))",
      want: [],
    },
    {
      decl: RES,
      type: "Res(Int, Text)",
      held: "Ok(1)",
      rhs: "v.flat-map(Err($1))",
      want: ["E0201 Expected Text but got Int"],
    },
    {
      decl: BAG,
      type: "Bag(Int)",
      held: "Some([1])",
      rhs: "v.flat-map(Some([$1.length.show]))",
      want: [],
    },
  ])("holds a flat-map fragment over $type to an answer of that type: `$rhs`", ({
    decl,
    type,
    held,
    rhs,
    want,
  }) => {
    expect(summariesOf(program(decl, type, held, rhs))).toEqual(want);
  });

  it.each([
    { held: "Some(2)", want: some(20) },
    { held: "Some(-1)", want: { _tag: "None" } },
    { held: "None", want: { _tag: "None" } },
  ])("runs a flat-map that answers the union itself from $held", {
    timeout: 30_000,
  }, async ({ held, want }) => {
    const rhs = "v.flat-map(if $1 > 0 then Some($1 * 10) else None)";
    const reducer = await loadReducer(program(PICK, "Pick", held, rhs), "r");
    expect(reducer.apply({}, {}).slots.res).toEqual(want);
  });
});
