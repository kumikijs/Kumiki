import { describe, expect, it } from "vitest";
import { errorsOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const DEFS = `type Pick = Some(Int) | None
type Maybe(T) = Some(T) | None
slot v : Pick = Some(1)
slot m : Maybe(Int) = Some(1)
slot o : Option(Int) = Some(1)
slot f : Option(Float) = Some(1.5)
slot b : Bool = true
slot n : Int = 0`;

/** The messages `n := <expr> + 1` draws: the operand's type is what `+` names when it is no number. */
const operandErrors = (expr: string): string[] =>
  errorsOf(withReducer(DEFS, `n := ${expr} + 1`)).map((e) => `${e.code} ${e.message}`);

describe("a branch holding a union's value beside branches written as tags that union holds", () => {
  it.each([
    ["a bare None after the union's value", "(if b then v else None)", "Pick"],
    ["a bare None before the union's value", "(if b then None else v)", "Pick"],
    ["a Some whose payload the union's variant holds", "(if b then v else Some(2))", "Pick"],
    ["a generic union's value beside a bare None", "(if b then None else m)", "Maybe(Int)"],
    ["match arms", "(match v with | Some(_) -> v | None -> None)", "Pick"],
    ["List items", "[None, v]", "List(Pick)"],
  ])("is that union's value: %s", (_what, expr, type) => {
    expect(operandErrors(expr)).toEqual([`E0201 Operator "+" expects a number but got ${type}`]);
  });

  it.each([
    ["a Some whose payload the union's variant does not hold", '(if b then v else Some("x"))'],
    ["an Option's value, which is written as no tag", "(if b then v else o)"],
  ])("decides no type beside %s", (_what, expr) => {
    expect(operandErrors(expr)).toEqual([]);
  });

  it.each([
    ["a union's value and a bare None", "v", "None"],
    ["an Option(Int) and an Option(Float), neither written as a tag", "o", "f"],
  ])("gives %s one type whichever is written first", (_what, x, y) => {
    expect(operandErrors(`(if b then ${x} else ${y})`)).toEqual(
      operandErrors(`(if b then ${y} else ${x})`),
    );
  });
});

// The union's own value is the reference: a member read through the `if` draws what it draws
// through `v`, in the same words.
describe("a member read through an if of a union's value and a bare None", () => {
  const messages = (expr: string) =>
    pointedErrorsOf(withReducer(DEFS, `n := ${expr}`)).map((e) => `${e.code} ${e.message}`);
  const RECEIVERS = ["(if b then v else None)", "(if b then None else v)"];
  const through = (members: [string, string[]][]) =>
    RECEIVERS.flatMap((receiver) =>
      members.map(([member, codes]) => ({ receiver, member, codes })),
    );

  it.each(
    through([
      [".get-or(7, 9)", ["E0213"]],
      [".get-or(1, 2, 3)", ["E0213"]],
      [".size", ["E0108"]],
      [".get-or(7)", []],
      [".get", []],
    ]),
  )("$member through $receiver draws what it does on v", ({ receiver, member, codes }) => {
    const reference = messages(`v${member}`);
    expect(reference.map((m) => m.split(" ")[0])).toEqual(codes);
    expect(messages(`${receiver}${member}`)).toEqual(reference);
  });

  // `.get` with an argument draws whatever it draws on the union's own value.
  it.each(RECEIVERS)("%s.get(1) draws what v.get(1) does", (receiver) => {
    expect(messages(`${receiver}.get(1)`)).toEqual(messages("v.get(1)"));
  });
});
