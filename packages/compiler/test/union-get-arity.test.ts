import { describe, expect, it } from "vitest";
import { builtSummariesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { AS_OPTION, AS_RESULT, cases, program, UNIONS } from "./helpers/union-readings.ts";

describe(".get's argument count on a program's own union that reads as an Option or a Result", () => {
  // The same call over the Option or Result the union is read as is the reference: it is refused
  // at the same place, in the same words, with the union as written where the receiver is named.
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

  it.each(cases(["v.get", "v.get()"]))("accepts $call on $type", ({ decl, type, held, call }) => {
    expect(pointedErrorsOf(program(decl, type, held, call))).toEqual([]);
  });

  it.each(UNIONS)("refuses to build v.get(1) on $type", ({ decl, type, held, name }) => {
    expect(builtSummariesOf(program(decl, type, held, "v.get(1)"))).toEqual([
      `E0213 Method ".get" on "${name}" takes no arguments and unwraps, but got 1 — ".get(key)" is the "Map" reading and ".get(index)" the "List" one`,
    ]);
  });
});

describe("an alias of an Option or a Result", () => {
  // Only a union is named as written: an alias names the Option or Result it stands for.
  it.each([
    { decl: "type Opt = Option(Int)", type: "Opt", held: "Some(1)", as: AS_OPTION },
    { decl: "type Got = Result(Int, Text)", type: "Got", held: "Ok(1)", as: AS_RESULT },
  ])("refuses v.get(1) on $type as on $as.type", ({ decl, type, held, as }) => {
    const reference = pointedErrorsOf(program(decl, as.type, as.held, "v.get(1)"));
    expect(reference.map((e) => e.code)).toEqual(["E0213"]);
    expect(pointedErrorsOf(program(decl, type, held, "v.get(1)"))).toEqual(reference);
  });
});

describe("a union that reads as neither an Option nor a Result", () => {
  // Such a union has no `.get`, which is E0108 whatever the count.
  it.each(["v.get", "v.get(1)"])("leaves %s to E0108", (call) => {
    const decl = "type Skipped = Some(Int) | Skip";
    expect(pointedErrorsOf(program(decl, "Skipped", "Skip", call)).map((e) => e.code)).toEqual([
      "E0108",
    ]);
  });
});
