import { describe, expect, it } from "vitest";
import { summariesOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const PICK = "type Pick = Some(Int) | Skip";
const OUTCOME = "type Outcome = Ok(Int) | Fail";
const RES = "type Res = Ok(Int) | Err(Text)";
const MAYBE = "type Maybe(T) = Some(T) | Gone";

/** `decl`, a slot `v` of `type` holding `held`, and a slot `n` of `into` written `rhs`. */
const program = (decl: string, type: string, held: string, into: string, rhs: string) =>
  withReducer(
    `${decl}\nslot v : ${type} = ${held}\nslot n : ${into} = ${seed(into)}`,
    `n := ${rhs}`,
  );

/** A value of each type a test writes `n` as, to start it at. */
function seed(into: string): string {
  const seeds: Readonly<Record<string, string>> = {
    Text: '""',
    Int: "0",
    Bool: "false",
    "List(Int)": "[]",
    "Option(Int)": "None",
    Pick: "Skip",
    Outcome: "Fail",
    Res: 'Err("")',
    "Maybe(Int)": "Gone",
    "Maybe(Text)": "Gone",
  };
  const value = seeds[into];
  if (value === undefined) throw new Error(`no seed for ${into}`);
  return value;
}

type ReferenceRow = {
  decl: string;
  type: string;
  held: string;
  as: { type: string; held: string };
  rhs: string;
  into?: string;
};

// The union read as the Option or Result whose variants it names, and a value of it.
const AS_OPTION = { type: "Option(Int)", held: "Some(1)" };
const AS_RESULT = { type: "Result(Int, Text)", held: "Ok(1)" };

describe("a member's result on a program's own union that names Some or Ok", () => {
  // The same member over the Option or Result the union is read as is the reference: its result
  // is reported against a slot it does not fit, so the union's is too, in the same words.
  it.each<ReferenceRow>([
    { decl: PICK, type: "Pick", held: "Some(1)", as: AS_OPTION, rhs: "v.get-or(7)" },
    { decl: PICK, type: "Pick", held: "Some(1)", as: AS_OPTION, rhs: "v.get" },
    { decl: PICK, type: "Pick", held: "Some(1)", as: AS_OPTION, rhs: "v.is-some" },
    { decl: PICK, type: "Pick", held: "Some(1)", as: AS_OPTION, rhs: "v.is-none" },
    { decl: PICK, type: "Pick", held: "Some(1)", as: AS_OPTION, rhs: "v.to-list" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", as: AS_RESULT, rhs: "v.get-or(7)" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", as: AS_RESULT, rhs: "v.get" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", as: AS_RESULT, rhs: "v.is-ok" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", as: AS_RESULT, rhs: "v.is-err" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", as: AS_RESULT, rhs: "v.to-option" },
    { decl: RES, type: "Res", held: "Ok(1)", as: AS_RESULT, rhs: "v.get-err", into: "Int" },
    { decl: MAYBE, type: "Maybe(Int)", held: "Some(1)", as: AS_OPTION, rhs: "v.get-or(7)" },
    { decl: MAYBE, type: "Maybe(Int)", held: "Some(1)", as: AS_OPTION, rhs: "v.to-list" },
  ])("is reported against a slot it does not fit as over $as.type: `$rhs` on $type", ({
    decl,
    type,
    held,
    as,
    rhs,
    into = "Text",
  }) => {
    const onReference = summariesOf(program("", as.type, as.held, into, rhs));
    expect(onReference).not.toEqual([]);
    expect(summariesOf(program(decl, type, held, into, rhs))).toEqual(onReference);
  });

  // filter, or and flat-map hand back the receiver or a value of its type, so their result is
  // the union itself, not the Option or Result it is read as.
  it.each([
    { decl: PICK, type: "Pick", held: "Some(1)", rhs: "v.filter($1 > 0)", got: "Pick" },
    { decl: PICK, type: "Pick", held: "Some(1)", rhs: "v.or(Some(2))", got: "Pick" },
    { decl: PICK, type: "Pick", held: "Some(1)", rhs: "v.flat-map(Some($1))", got: "Pick" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", rhs: "v.or(Ok(2))", got: "Outcome" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", rhs: "v.flat-map(Fail)", got: "Outcome" },
    {
      decl: MAYBE,
      type: "Maybe(Int)",
      held: "Some(1)",
      rhs: "v.filter($1 > 0)",
      got: "Maybe(Int)",
    },
  ])("is the union itself for `$rhs` on $type", ({ decl, type, held, rhs, got }) => {
    expect(summariesOf(program(decl, type, held, "Text", rhs))).toEqual([
      `E0201 Expected Text but got ${got}`,
    ]);
  });

  it.each([
    { decl: PICK, type: "Pick", held: "Some(1)", into: "Int", rhs: "v.get-or(7)" },
    { decl: PICK, type: "Pick", held: "Some(1)", into: "Int", rhs: "v.get" },
    { decl: PICK, type: "Pick", held: "Some(1)", into: "Bool", rhs: "v.is-some" },
    { decl: PICK, type: "Pick", held: "Some(1)", into: "List(Int)", rhs: "v.to-list" },
    { decl: PICK, type: "Pick", held: "Some(1)", into: "Pick", rhs: "v.filter($1 > 0)" },
    { decl: PICK, type: "Pick", held: "Some(1)", into: "Pick", rhs: "v.or(Skip)" },
    { decl: PICK, type: "Pick", held: "Some(1)", into: "Pick", rhs: "v.flat-map(Skip)" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", into: "Bool", rhs: "v.is-err" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", into: "Option(Int)", rhs: "v.to-option" },
    { decl: OUTCOME, type: "Outcome", held: "Ok(1)", into: "Outcome", rhs: "v.or(Fail)" },
    { decl: RES, type: "Res", held: "Ok(1)", into: "Text", rhs: "v.get-err" },
    { decl: MAYBE, type: "Maybe(Int)", held: "Some(1)", into: "Int", rhs: "v.get" },
    {
      decl: MAYBE,
      type: "Maybe(Int)",
      held: "Some(1)",
      into: "Maybe(Text)",
      rhs: "v.flat-map(Some($1.show))",
    },
  ])("fits a $into slot: `$rhs` on $type", ({ decl, type, held, into, rhs }) => {
    expect(summariesOf(program(decl, type, held, into, rhs))).toEqual([]);
  });

  // A flat-map fragment over a generic union may answer it at another type argument, so the
  // result keeps that argument open rather than the receiver's.
  it("leaves a flat-map result's type argument open where only the Some's payload holds it", () => {
    expect(
      summariesOf(program(MAYBE, "Maybe(Int)", "Some(1)", "Text", "v.flat-map(Some($1.show))")),
    ).toEqual(["E0201 Expected Text but got Maybe(?)"]);
  });

  // A Result has no filter, so the result is not the union's, whatever else reports the call.
  it("gives no result type to a member the Result it is read as lacks: `v.filter` on Outcome", () => {
    const reports = summariesOf(program(OUTCOME, "Outcome", "Ok(1)", "Text", "v.filter($1 > 0)"));
    expect(reports.filter((r) => r.startsWith("E0201"))).toEqual([]);
  });

  it("gives map's result what it is over the Option", () => {
    const rhs = "v.map($1 + 1)";
    expect(summariesOf(program(PICK, "Pick", "Some(1)", "Text", rhs))).toEqual(
      summariesOf(program("", AS_OPTION.type, AS_OPTION.held, "Text", rhs)),
    );
  });
});
