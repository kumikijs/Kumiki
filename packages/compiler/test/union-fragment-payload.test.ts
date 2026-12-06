import { describe, expect, it } from "vitest";
import { summariesOf } from "./helpers/diagnostics.ts";
import { loadReducer } from "./helpers/module.ts";
import { withReducer } from "./helpers/programs.ts";

const PAIRS = "type Pairs = Some(List(Int)) | Skip";
const ROWS = "type Rows = Ok(List(Int)) | Fail";
const MAYBE = "type Maybe(T) = Some(T) | Gone";
const POINT = "type Point = Some(Tuple(Int, Int)) | Off";
const CHECKED = "type Checked = Ok(Int) | Err(List(Int))";
const MIXED = "type Mixed = Some(List(Int)) | Ok(Int) | Neither";
const LOUD = `fn loud(t: Text) -> Text = t + "!"`;

const some = (v: unknown) => ({ _tag: "Some", _0: v });
const ok = (v: unknown) => ({ _tag: "Ok", _0: v });

/** `decl` and slots `v` and `res`, both of `type` and starting at `held`, with `res := rhs`. */
const program = (decl: string, type: string, held: string, rhs: string) =>
  withReducer(
    `${decl}\n${LOUD}\nslot v : ${type} = ${held}\nslot res : ${type} = ${held}`,
    `res := ${rhs}`,
  );

async function written(decl: string, type: string, held: string, rhs: string) {
  const reducer = await loadReducer(program(decl, type, held, rhs), "r");
  return reducer.apply({}, {}).slots.res;
}

describe("a fragment over a program's own union that names Some or Ok", () => {
  it.each([
    {
      on: "a Some of two items",
      decl: PAIRS,
      type: "Pairs",
      held: "Some([1, 2])",
      rhs: "v.map($1)",
      want: some([1, 2]),
    },
    {
      on: "a Some of two items",
      decl: PAIRS,
      type: "Pairs",
      held: "Some([1, 2])",
      rhs: "v.filter($1.length == 2)",
      want: some([1, 2]),
    },
    {
      on: "an Ok of two items",
      decl: ROWS,
      type: "Rows",
      held: "Ok([1, 2])",
      rhs: "v.map($1)",
      want: ok([1, 2]),
    },
    {
      on: "a generic union applied to a List",
      decl: MAYBE,
      type: "Maybe(List(Int))",
      held: "Some([1, 2])",
      rhs: "v.map($1)",
      want: some([1, 2]),
    },
    {
      on: "a Some of two items",
      decl: PAIRS,
      type: "Pairs",
      held: "Some([1, 2])",
      rhs: "v.flat-map(Some($1))",
      want: some([1, 2]),
    },
    {
      on: "a Some of a Tuple(A, B)",
      decl: POINT,
      type: "Point",
      held: "Some((1, 2))",
      rhs: "v.map(($2, $1))",
      want: some([2, 1]),
    },
  ])("hands the fragment the payload of $on as an Option or a Result does: `$rhs`", {
    timeout: 30_000,
  }, async ({ decl, type, held, rhs, want }) => {
    expect(await written(decl, type, held, rhs)).toEqual(want);
  });

  // The same fragment over the Option or Result of the payload's type is the reference.
  it.each([
    {
      what: "$2 in a map",
      decl: PAIRS,
      type: "Pairs",
      held: "Some([1])",
      rhs: "v.map($2)",
      ref: "Option(List(Int))",
      refHeld: "None",
    },
    {
      what: "$2 in a filter",
      decl: PAIRS,
      type: "Pairs",
      held: "Some([1])",
      rhs: "v.filter($2 > 0)",
      ref: "Option(List(Int))",
      refHeld: "None",
    },
    {
      what: "a Some's payload where a Text is wanted",
      decl: PAIRS,
      type: "Pairs",
      held: "Some([1])",
      rhs: "v.map(loud($1))",
      ref: "Option(List(Int))",
      refHeld: "None",
    },
    {
      what: "an Ok's payload where a Text is wanted",
      decl: ROWS,
      type: "Rows",
      held: "Ok([1])",
      rhs: "v.map(loud($1))",
      ref: "Result(List(Int), Int)",
      refHeld: "Err(0)",
    },
    {
      what: "a flat-map's payload where a Text is wanted",
      decl: PAIRS,
      type: "Pairs",
      held: "Some([1])",
      rhs: "v.flat-map(Some([loud($1).length]))",
      ref: "Option(List(Int))",
      refHeld: "None",
    },
    {
      what: "an Err's payload where a Text is wanted",
      decl: CHECKED,
      type: "Checked",
      held: "Ok(1)",
      rhs: "v.map-err(loud($1))",
      ref: "Result(Int, List(Int))",
      refHeld: "Ok(1)",
    },
    {
      what: "a generic union's payload where a Text is wanted",
      decl: MAYBE,
      type: "Maybe(Int)",
      held: "Some(1)",
      rhs: "v.map(loud($1))",
      ref: "Option(Int)",
      refHeld: "None",
    },
  ])("reports $what as it does on the Option or Result: `$rhs`", ({
    decl,
    type,
    held,
    rhs,
    ref,
    refHeld,
  }) => {
    const onReference = summariesOf(program("", ref, refHeld, rhs));
    expect(onReference).not.toEqual([]);
    expect(summariesOf(program(decl, type, held, rhs))).toEqual(onReference);
  });

  // Its fragment could be handed either variant's payload, so neither decides `$1`.
  it("reads a union that names variants of both an Option and a Result as neither", () => {
    expect(summariesOf(program(MIXED, "Mixed", "Some([1])", "v.map(loud($1))"))).toEqual([]);
  });
});
