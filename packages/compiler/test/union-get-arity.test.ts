import { describe, expect, it } from "vitest";
import { builtSummariesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const PICK = "type Pick = Some(Int) | Skip";
const OUTCOME = "type Outcome = Ok(Int) | Fail";
const RES = "type Res = Ok(Int) | Err(Text)";
const JOB = "type Job = Done | Err(Text)";
const MAYBE = "type Maybe(T) = Some(T) | Gone";

/** `decl`, a slot `v` of `type` holding `held`, and a reducer writing `call` into an `Int` slot. */
const program = (decl: string, type: string, held: string, call: string) =>
  withReducer(`${decl}\nslot v : ${type} = ${held}\nslot n : Int = 0`, `n := ${call}`);

type Row = {
  decl: string;
  type: string;
  held: string;
  /** The name the message gives the receiver. */
  name: string;
  /** The `Option` or `Result` the union is read as, and a value of it. */
  as: { name: string; type: string; held: string };
};

const AS_OPTION = { name: "Option", type: "Option(Int)", held: "Some(1)" };
const AS_RESULT = { name: "Result", type: "Result(Int, Text)", held: "Ok(1)" };

const UNIONS: Row[] = [
  { decl: PICK, type: "Pick", held: "Some(1)", name: "Pick", as: AS_OPTION },
  { decl: OUTCOME, type: "Outcome", held: "Ok(1)", name: "Outcome", as: AS_RESULT },
  { decl: RES, type: "Res", held: "Ok(1)", name: "Res", as: AS_RESULT },
  { decl: JOB, type: "Job", held: "Done", name: "Job", as: AS_RESULT },
  { decl: MAYBE, type: "Maybe(Int)", held: "Some(1)", name: "Maybe", as: AS_OPTION },
];

const cases = (calls: string[]) => UNIONS.flatMap((row) => calls.map((call) => ({ ...row, call })));

describe(".get's argument count on a program's own union that names Some or Ok", () => {
  // The same call over the Option or Result the union is read as is the reference: it is refused
  // at the same place, in the same words, with the union's name where the receiver is named.
  const refused = cases(["v.get(1)", "v.get(1, 2)"]);

  it.each(refused)("$call on $type is refused as on $as.type", (row) => {
    const { decl, type, held, name, as, call } = row;
    const reference = pointedErrorsOf(program(decl, as.type, as.held, call));
    expect(reference.map((e) => e.code)).toEqual(["E0213"]);
    const expected = reference.map((e) => ({
      ...e,
      message: e.message.replace(`on "${as.name}"`, `on "${name}"`),
    }));
    expect(pointedErrorsOf(program(decl, type, held, call))).toEqual(expected);
  });

  it.each(UNIONS)("names the readings $type is not read as", ({ decl, type, held }) => {
    const [only] = pointedErrorsOf(program(decl, type, held, "v.get(1)"));
    expect(only?.message).toContain(
      '".get(key)" is the "Map" reading and ".get(index)" the "List" one',
    );
  });

  it.each(cases(["v.get", "v.get()"]))("accepts $call on $type", ({ decl, type, held, call }) => {
    expect(pointedErrorsOf(program(decl, type, held, call))).toEqual([]);
  });

  it.each(UNIONS)("refuses to build v.get(1) on $type", ({ decl, type, held, name }) => {
    expect(builtSummariesOf(program(decl, type, held, "v.get(1)"))).toEqual([
      `E0213 Method ".get" on "${name}" takes no arguments and unwraps, but got 1 — ".get(key)" is the "Map" reading and ".get(index)" the "List" one`,
    ]);
  });
});

describe("a union that names both Some and Ok keeps the count of no reading", () => {
  // It is read as neither an Option nor a Result, so the count is refused only past every
  // reading, as on a receiver the checker cannot decide.
  const mixed = (call: string) =>
    program("type Mixed = Some(Int) | Ok(Int) | Neither", "Mixed", "Neither", call);

  it("accepts one argument and refuses a second", () => {
    expect(pointedErrorsOf(mixed("v.get(1)"))).toEqual([]);
    expect(pointedErrorsOf(mixed("v.get(1, 2)"))).toEqual([
      {
        code: "E0213",
        message:
          'Method ".get" takes no arguments or one, but got 2 — no receiver has a reading that takes more',
        text: "v.get(1, 2)",
      },
    ]);
  });
});
