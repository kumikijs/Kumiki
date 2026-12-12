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
    decl: "type Pick = Some(Int) | None",
    type: "Pick",
    held: "None",
    payload: "Int",
    as: { type: "Option(Int)", held: "None" },
    wrong: INT_WRONG,
    right: INT_RIGHT,
  },
  {
    decl: "type Outcome(T, E) = Ok(T) | Err(E)",
    type: "Outcome(Int, Text)",
    held: 'Err("no")',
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
    decl: "type Maybe(T) = Some(T) | None",
    type: "Maybe(Int)",
    held: "None",
    payload: "Int",
    as: { type: "Option(Int)", held: "None" },
    wrong: INT_WRONG,
    right: INT_RIGHT,
  },
  {
    decl: "type Box = Some(List(Int)) | None",
    type: "Box",
    held: "None",
    payload: "List(Int)",
    as: { type: "Option(List(Int))", held: "None" },
    wrong: ['["a"]', "1", '"x"'],
    right: ["[]", "[1, 2]", "n"],
  },
];

const calls = (pick: (row: Row) => string[]) =>
  UNIONS.flatMap((row) => pick(row).map((d) => ({ ...row, call: `v.get-or(${d})` })));

describe("get-or's default on a program's own union that reads as an Option or a Result", () => {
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
        `type Pick = Some(Int) | None\nslot v : ${type} = ${held}\nslot n : Int = 0\nslot label : Text = ""`,
        body,
      );
    // A message that names the receiver names the union, as get-or's count does on it.
    const reference = pointedErrorsOf(on("Option(Int)", "None")).map((e) => ({
      ...e,
      message: e.message.replace('on "Option"', 'on "Pick"'),
    }));
    expect(reference).not.toEqual([]);
    expect(pointedErrorsOf(on("Pick", "None"))).toEqual(reference);
  });

  it("refuses to build a Text default for an Int payload", () => {
    const src = program("type Pick = Some(Int) | None", "Pick", "None", "Int", 'v.get-or("x")');
    expect(builtSummariesOf(src)).toEqual(["E0201 Expected Int but got Text"]);
  });
});

describe("a union that reads as neither an Option nor a Result", () => {
  // Such a union has no `get-or`, which is E0108 whatever the default: one with a variant that is
  // no Option or Result tag, and one whose `Some` carries other than one payload.
  it.each([
    { decl: "type Skipped = Some(Int) | Skip", type: "Skipped", held: "Skip" },
    { decl: "type Pair = Some(Int, Text) | None", type: "Pair", held: "None" },
  ])('leaves v.get-or("x") on $type to E0108', ({ decl, type, held }) => {
    const src = withReducer(
      `${decl}\nslot v : ${type} = ${held}\nslot t : Text = ""`,
      't := v.get-or("x")',
    );
    expect(pointedErrorsOf(src).map((e) => e.code)).toEqual(["E0108"]);
  });
});
