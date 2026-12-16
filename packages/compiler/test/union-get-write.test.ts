import { describe, expect, it } from "vitest";
import { codesOf, summariesOf } from "./helpers/diagnostics.ts";
import { withReducer, withRoot } from "./helpers/programs.ts";

const PICK = "type Pick = Some(Int) | None";
const OUTCOME = "type Outcome(T, E) = Ok(T) | Err(E)";
const RES = "type Res = Ok(Int) | Err(Text)";
const JOB = "type Job = Ok({done: Int, note: Text}) | Err(Text)";
const BAG = "type Bag = Some(List(Int)) | None";
const TALLY = "type Tally = Some(Map(Text, Int)) | None";
const MAYBE = "type Maybe(T) = Some(T) | None";
const OUTER = `${PICK}\ntype Outer = Some(Pick) | None`;

/** `decl`, a slot `v` of `type` holding `held`, and a reducer that runs `write`. */
const program = (decl: string, type: string, held: string, write: string) =>
  withReducer(`${decl}\nslot v : ${type} = ${held}`, write);

type Row = { decl: string; type: string; held: string; write: string };
type ReferenceRow = Row & { as: { type: string; held: string } };

// The Option or Result the union reads as, and a value of it.
const AS_OPTION = { type: "Option(Int)", held: "Some(1)" };
const AS_RESULT = { type: "Result(Int, Text)", held: "Ok(1)" };
const JOB_AS_RESULT = {
  type: "Result({done: Int, note: Text}, Text)",
  held: 'Ok({done: 0, note: ""})',
};
const JOB_HELD = 'Ok({done: 0, note: ""})';

describe("a write through .get on a program's own union that reads as an Option or a Result", () => {
  // The same write on the Option or Result the union is read as is the reference: what it
  // reports there, the union's write reports too, in the same words.
  it.each<ReferenceRow>([
    { decl: PICK, type: "Pick", held: "Some(1)", as: AS_OPTION, write: 'v.get := "x"' },
    {
      decl: OUTCOME,
      type: "Outcome(Int, Text)",
      held: "Ok(1)",
      as: AS_RESULT,
      write: 'v.get := "x"',
    },
    { decl: RES, type: "Res", held: "Ok(1)", as: AS_RESULT, write: "v.get := true" },
    { decl: MAYBE, type: "Maybe(Int)", held: "Some(1)", as: AS_OPTION, write: 'v.get := "x"' },
    { decl: JOB, type: "Job", held: JOB_HELD, as: JOB_AS_RESULT, write: "v.get.note := 5" },
    {
      decl: JOB,
      type: "Job",
      held: JOB_HELD,
      as: JOB_AS_RESULT,
      write: 'v.get := {done: "no", note: "x"}',
    },
    { decl: JOB, type: "Job", held: JOB_HELD, as: JOB_AS_RESULT, write: "v.get.nope := 1" },
    {
      decl: BAG,
      type: "Bag",
      held: "Some([1])",
      as: { type: "Option(List(Int))", held: "Some([1])" },
      write: 'v.get[0] := "x"',
    },
    {
      decl: TALLY,
      type: "Tally",
      held: 'Some({"a": 1})',
      as: { type: "Option(Map(Text, Int))", held: 'Some({"a": 1})' },
      write: 'v.get["a"] := "x"',
    },
    // Below another step: a record field holding the union, and a union whose payload is one.
    {
      decl: PICK,
      type: "{p: Pick}",
      held: "{p: Some(1)}",
      as: { type: "{p: Option(Int)}", held: "{p: Some(1)}" },
      write: 'v.p.get := "x"',
    },
    {
      decl: OUTER,
      type: "Outer",
      held: "Some(Some(1))",
      as: { type: "Option(Option(Int))", held: "Some(Some(1))" },
      write: 'v.get.get := "x"',
    },
  ])("is reported as over $as.type: `$write` on $type", ({ decl, type, held, as, write }) => {
    const onReference = summariesOf(program("", as.type, as.held, write));
    expect(onReference).not.toEqual([]);
    expect(summariesOf(program(decl, type, held, write))).toEqual(onReference);
  });

  it.each<Row>([
    { decl: PICK, type: "Pick", held: "Some(1)", write: "v.get := 5" },
    { decl: OUTCOME, type: "Outcome(Int, Text)", held: "Ok(1)", write: "v.get := 5" },
    { decl: MAYBE, type: "Maybe(Text)", held: 'Some("a")', write: 'v.get := "x"' },
    { decl: JOB, type: "Job", held: JOB_HELD, write: "v.get.done := 3" },
    { decl: JOB, type: "Job", held: JOB_HELD, write: 'v.get := {done: 1, note: "x"}' },
    { decl: BAG, type: "Bag", held: "Some([1])", write: "v.get[0] := 2" },
    { decl: TALLY, type: "Tally", held: 'Some({"a": 1})', write: 'v.get["a"] := 2' },
    { decl: PICK, type: "{p: Pick}", held: "{p: Some(1)}", write: "v.p.get := 5" },
    { decl: OUTER, type: "Outer", held: "Some(Some(1))", write: "v.get.get := 5" },
  ])("passes a value of the payload's type: `$write` on $type", ({ decl, type, held, write }) => {
    expect(summariesOf(program(decl, type, held, write))).toEqual([]);
  });

  // A union that reads as neither has no `.get` to write through: one naming tags of both, and
  // one whose `Some` carries no payload or more than one.
  it.each<Row>([
    {
      decl: "type Both = Some(Int) | Ok(Text)",
      type: "Both",
      held: "Some(1)",
      write: "v.get := true",
    },
    { decl: "type Flag = Some | None", type: "Flag", held: "None", write: 'v.get := "x"' },
    {
      decl: "type Pair = Some(Int, Text) | None",
      type: "Pair",
      held: "None",
      write: 'v.get := "x"',
    },
  ])("leaves the write to E0108 where the union reads as neither: $decl", ({
    decl,
    type,
    held,
    write,
  }) => {
    expect(codesOf(program(decl, type, held, write))).toEqual(["E0108"]);
  });

  it("holds an input's bind= through it to the payload's type, as over the Option", () => {
    const bind = (decl: string, type: string, held: string) =>
      summariesOf(withRoot("input(bind=v.get)", `${decl}\nslot v : ${type} = ${held}`));
    const onReference = bind("", AS_OPTION.type, AS_OPTION.held);
    expect(onReference).not.toEqual([]);
    expect(bind(PICK, "Pick", "Some(1)")).toEqual(onReference);
  });
});
