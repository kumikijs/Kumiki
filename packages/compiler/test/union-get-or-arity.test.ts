import { describe, expect, it } from "vitest";
import { builtSummariesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const PICK = "type Pick = Some(Int) | None";
const RES = "type Res = Ok(Int) | Err(Text)";
const MAYBE = "type Maybe(T) = Some(T) | None";
const OUTCOME = "type Outcome(T, E) = Ok(T) | Err(E)";
const NOMINAL = `${PICK}\ntype Kept = nominal Pick`;

/** `decl`, a slot `v` of `type` holding `held`, and a reducer writing `call` into an `Int` slot. */
const program = (decl: string, type: string, held: string, call: string) =>
  withReducer(`${decl}\nslot v : ${type} = ${held}\nslot n : Int = 0`, `n := ${call}`);

type Row = {
  decl: string;
  type: string;
  held: string;
  /** The name the message gives the receiver: a named type's name, else the type as written. */
  name: string;
  /** The `Option` or `Result` the union is read as, and a value of it. */
  as: { name: string; type: string; held: string };
};

const AS_OPTION = { name: "Option", type: "Option(Int)", held: "Some(1)" };
const AS_RESULT = { name: "Result", type: "Result(Int, Text)", held: "Ok(1)" };

const UNIONS: Row[] = [
  { decl: PICK, type: "Pick", held: "Some(1)", name: "Pick", as: AS_OPTION },
  { decl: RES, type: "Res", held: "Ok(1)", name: "Res", as: AS_RESULT },
  { decl: MAYBE, type: "Maybe(Int)", held: "Some(1)", name: "Maybe", as: AS_OPTION },
  { decl: OUTCOME, type: "Outcome(Int, Text)", held: "Ok(1)", name: "Outcome", as: AS_RESULT },
  { decl: "", type: "Some(Int) | None", held: "Some(1)", name: "Some(Int) | None", as: AS_OPTION },
  {
    decl: "",
    type: "Ok(Int) | Err(Text)",
    held: "Ok(1)",
    name: "Ok(Int) | Err(Text)",
    as: AS_RESULT,
  },
  { decl: PICK, type: "nominal Pick", held: "Some(1)", name: "nominal Pick", as: AS_OPTION },
  { decl: NOMINAL, type: "Kept", held: "Some(1)", name: "Kept", as: AS_OPTION },
];

const cases = (calls: string[]) => UNIONS.flatMap((row) => calls.map((call) => ({ ...row, call })));

describe(".get-or's argument count on a program's own union that reads as an Option or a Result", () => {
  // The same call over the Option or Result the union is read as is the reference: it is refused
  // at the same place, in the same words, with the union as written where the receiver is named.
  it.each(
    cases(["v.get-or(1, 2)", "v.get-or(1, 2, 3)"]),
  )("$call on $type is refused as on $as.type", ({ decl, type, held, name, as, call }) => {
    const reference = pointedErrorsOf(program(decl, as.type, as.held, call));
    expect(reference.map((e) => e.code)).toEqual(["E0213"]);
    const expected = reference.map((e) => ({
      ...e,
      message: e.message.replace(`on "${as.name}"`, `on "${name}"`),
    }));
    expect(pointedErrorsOf(program(decl, type, held, call))).toEqual(expected);
  });

  // With no argument the call never reaches the count of a reading: the minimum every `.get-or`
  // takes refuses it first, in words that name no receiver, once over a union as over an Option.
  it.each(UNIONS)("refuses v.get-or() on $type as on $as.type", ({ decl, type, held, as }) => {
    const reference = pointedErrorsOf(program(decl, as.type, as.held, "v.get-or()"));
    expect(reference.map((e) => e.code)).toEqual(["E0213"]);
    expect(pointedErrorsOf(program(decl, type, held, "v.get-or()"))).toEqual(reference);
  });

  it.each(UNIONS)("accepts v.get-or(0) on $type", ({ decl, type, held }) => {
    expect(pointedErrorsOf(program(decl, type, held, "v.get-or(0)"))).toEqual([]);
  });

  it.each(UNIONS)("refuses to build v.get-or(1, 2) on $type", ({ decl, type, held, name }) => {
    expect(builtSummariesOf(program(decl, type, held, "v.get-or(1, 2)"))).toEqual([
      `E0213 Method ".get-or" on "${name}" expects 1 argument(s) (default) but got 2 — ".get-or(key, default)" is the "Map" reading`,
    ]);
  });
});

describe("an alias of an Option or a Result", () => {
  // Only a union is named as written: an alias names the Option or Result it stands for.
  it.each([
    { decl: "type Opt = Option(Int)", type: "Opt", held: "Some(1)", as: AS_OPTION },
    { decl: "type Got = Result(Int, Text)", type: "Got", held: "Ok(1)", as: AS_RESULT },
  ])("refuses v.get-or(1, 2) on $type as on $as.type", ({ decl, type, held, as }) => {
    const reference = pointedErrorsOf(program(decl, as.type, as.held, "v.get-or(1, 2)"));
    expect(reference.map((e) => e.code)).toEqual(["E0213"]);
    expect(pointedErrorsOf(program(decl, type, held, "v.get-or(1, 2)"))).toEqual(reference);
  });
});

describe("a union that reads as neither an Option nor a Result", () => {
  // Such a union has no `.get-or`, which is E0108 whatever the count.
  it.each(["v.get-or(0)", "v.get-or(1, 2)"])("leaves %s to E0108", (call) => {
    const decl = "type Skipped = Some(Int) | Skip";
    expect(pointedErrorsOf(program(decl, "Skipped", "Skip", call)).map((e) => e.code)).toEqual([
      "E0108",
    ]);
  });
});
