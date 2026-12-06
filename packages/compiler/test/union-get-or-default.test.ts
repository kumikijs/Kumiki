import { describe, expect, it } from "vitest";
import { builtSummariesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

/** `decl`, a slot `v` of `type` holding `held`, and a reducer writing `call` into a slot of `into`. */
const program = (decl: string, type: string, held: string, into: string, call: string) =>
  withReducer(
    `${decl}\nslot v : ${type} = ${held}\nslot n : ${into} = ${zeroOf(into)}`,
    `n := ${call}`,
  );

const zeroOf = (type: string): string =>
  type === "Int" ? "0" : type === "Text" ? '""' : type.startsWith("List") ? "[]" : "false";

type Row = {
  decl: string;
  type: string;
  held: string;
  /** The `Some` / `Ok` payload, the type of the slot the call is written into. */
  payload: string;
  /** The `Option` or `Result` the union is read as, and a value of it. */
  as: { type: string; held: string };
  /** Defaults that are not a value of the payload. */
  wrong: string[];
  /** Defaults that are. */
  right: string[];
};

const INT_WRONG = ['"x"', "true", "[1]", "{k: 1}", "Some(1)"];
const INT_RIGHT = ["0", "n", "n + 1"];

const UNIONS: Row[] = [
  {
    decl: "type Pick = Some(Int) | Skip",
    type: "Pick",
    held: "Skip",
    payload: "Int",
    as: { type: "Option(Int)", held: "None" },
    wrong: INT_WRONG,
    right: INT_RIGHT,
  },
  {
    decl: "type Outcome = Ok(Int) | Fail",
    type: "Outcome",
    held: "Fail",
    payload: "Int",
    as: { type: "Result(Int, Text)", held: 'Err("no")' },
    wrong: INT_WRONG,
    right: INT_RIGHT,
  },
  {
    decl: "type Res = Ok(Int) | Err(Text)",
    type: "Res",
    held: 'Err("no")',
    payload: "Int",
    as: { type: "Result(Int, Text)", held: 'Err("no")' },
    wrong: INT_WRONG,
    right: INT_RIGHT,
  },
  {
    decl: "type Maybe(T) = Some(T) | Gone",
    type: "Maybe(Int)",
    held: "Gone",
    payload: "Int",
    as: { type: "Option(Int)", held: "None" },
    wrong: INT_WRONG,
    right: INT_RIGHT,
  },
  {
    decl: "type Box = Some(List(Int)) | Empty",
    type: "Box",
    held: "Empty",
    payload: "List(Int)",
    as: { type: "Option(List(Int))", held: "None" },
    wrong: ['["a"]', "1", '"x"'],
    right: ["[]", "[1, 2]", "n"],
  },
];

const calls = (pick: (row: Row) => string[]) =>
  UNIONS.flatMap((row) => pick(row).map((d) => ({ ...row, call: `v.get-or(${d})` })));

describe("get-or's default on a program's own union that names Some or Ok", () => {
  // The same call over the Option or Result the union is read as is the reference: the default is
  // refused there in the same words, at the same place.
  it.each(calls((r) => r.wrong))("$call on $type is refused as on $as.type", ({
    decl,
    type,
    held,
    payload,
    as,
    call,
  }) => {
    const reference = pointedErrorsOf(program(decl, as.type, as.held, payload, call));
    expect(reference.map((e) => e.code)).toEqual(["E0201"]);
    expect(pointedErrorsOf(program(decl, type, held, payload, call))).toEqual(reference);
  });

  it.each(calls((r) => r.right))("$call on $type is accepted as on $as.type", ({
    decl,
    type,
    held,
    payload,
    as,
    call,
  }) => {
    expect(pointedErrorsOf(program(decl, as.type, as.held, payload, call))).toEqual([]);
    expect(pointedErrorsOf(program(decl, type, held, payload, call))).toEqual([]);
  });

  it.each([
    'label := v.get-or("x")',
    "label := v.get-or(0)",
    'n := v.get-or(1, "x")',
    'n := v.get-or("x").show.length',
  ])("%s on Pick reports what it reports on Option(Int)", (body) => {
    const on = (type: string, held: string) =>
      withReducer(
        `type Pick = Some(Int) | Skip\nslot v : ${type} = ${held}\nslot n : Int = 0\nslot label : Text = ""`,
        body,
      );
    // A message that names the receiver names the union, as get-or's count does on it.
    const reference = pointedErrorsOf(on("Option(Int)", "None")).map((e) => ({
      ...e,
      message: e.message.replace('on "Option"', 'on "Pick"'),
    }));
    expect(reference).not.toEqual([]);
    expect(pointedErrorsOf(on("Pick", "Skip"))).toEqual(reference);
  });

  it("refuses to build a Text default for an Int payload", () => {
    const src = program("type Pick = Some(Int) | Skip", "Pick", "Skip", "Int", 'v.get-or("x")');
    expect(builtSummariesOf(src)).toEqual(["E0201 Expected Int but got Text"]);
  });
});

describe("a union get-or reads no payload from holds its default to nothing", () => {
  // A union naming both Some and Ok is read as neither; one whose Ok is missing, or whose Some
  // carries other than one payload, is read with a payload the checker cannot type.
  it.each([
    { decl: "type Mixed = Some(Int) | Ok(Int) | Neither", type: "Mixed", held: "Neither" },
    { decl: "type Job = Done | Err(Text)", type: "Job", held: "Done" },
    { decl: "type Pair = Some(Int, Text) | Skip", type: "Pair", held: "Skip" },
  ])('accepts v.get-or("x") on $type', ({ decl, type, held }) => {
    const src = withReducer(
      `${decl}\nslot v : ${type} = ${held}\nslot t : Text = ""`,
      't := v.get-or("x")',
    );
    expect(pointedErrorsOf(src)).toEqual([]);
  });
});
