import { describe, expect, it } from "vitest";
import { apartMessage, errorsOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const DEFS = `type Pick = Some(Int) | None
type Maybe(T) = Some(T) | None
slot v : Pick = Some(1)
slot m : Maybe(Int) = Some(1)
slot o : Option(Int) = Some(1)
slot f : Option(Float) = Some(1.5)
slot b : Bool = true
slot n : Int = 0`;

// The same slots with no union of the program's own declaring `Some` or `None`.
const NO_UNION_DEFS = `slot f : Option(Float) = Some(1.5)
slot b : Bool = true
slot n : Int = 0`;

// A generic union whose bare `Other` leaves its parameter open.
const TRI_DEFS = `type Tri(T) = Some(T) | None | Other
slot t : Tri(Int) = Other
slot b : Bool = true
slot n : Int = 0`;

/** The messages `n := <expr> + 1` draws: the operand's type is what `+` names when it is no number. */
const operandErrors = (expr: string, defs = DEFS): string[] =>
  errorsOf(withReducer(defs, `n := ${expr} + 1`)).map((e) => `${e.code} ${e.message}`);

describe("a branch holding a union's value beside branches written as tags that union holds", () => {
  it.each([
    ["a bare None after the union's value", "(if b then v else None)", "Pick"],
    ["a bare None before the union's value", "(if b then None else v)", "Pick"],
    ["a Some whose payload the union's variant holds", "(if b then v else Some(2))", "Pick"],
    ["a generic union's value beside a bare None", "(if b then None else m)", "Maybe(Int)"],
    ["match arms", "(match v with | Some(_) -> v | None -> None)", "Pick"],
    ["List items", "[None, v]", "List(Pick)"],
    [
      "an else-if ending in a Some the union's variant holds",
      "(if b then v else if b then None else Some(2))",
      "Pick",
    ],
    [
      "an else-if ending in the union's value",
      "(if b then None else if b then None else v)",
      "Pick",
    ],
    ["Map values", '{"a": None, "b": v}', "Map(Text, Pick)"],
    ["Map keys", "{(v): 1, None: 2}", "Map(Pick, Int)"],
  ])("is that union's value: %s", (_what, expr, type) => {
    expect(operandErrors(expr)).toEqual([`E0201 Operator "+" expects a number but got ${type}`]);
  });

  it.each([
    [
      "a Some whose payload the union's variant does not hold",
      '(if b then v else Some("x"))',
      "Option(Text)",
    ],
    ["an Option's value, which is written as no tag", "(if b then v else o)", "Option(Int)"],
    [
      "an else-if ending in a Some the union's variant does not hold",
      '(if b then v else if b then None else Some("x"))',
      "Option(Text)",
    ],
  ])("shares no type with %s", (_what, expr, got) => {
    expect(operandErrors(expr)).toEqual([`E0201 ${apartMessage("Pick", got, "branch")}`]);
  });

  it.each([
    ["an if", "(if b then f else Some(1))", "Option(Float)"],
    ["a List", "[f, Some(1)]", "List(Option(Float))"],
  ])("reads %s of an Option and a Some as it does with no union of the program's own declaring Some", (_what, expr, type) => {
    const want = [`E0201 Operator "+" expects a number but got ${type}`];
    expect(operandErrors(expr)).toEqual(want);
    expect(operandErrors(expr, NO_UNION_DEFS)).toEqual(want);
  });

  it.each([
    ["a union's value and a bare None", "v", "None"],
    ["an Option(Int) and an Option(Float), neither written as a tag", "o", "f"],
  ])("gives %s the same result whichever is written first", (_what, x, y) => {
    expect(operandErrors(`(if b then ${x} else ${y})`)).toEqual(
      operandErrors(`(if b then ${y} else ${x})`),
    );
  });
});

describe("a generic union's bare tag that leaves its parameter open, beside its written tags", () => {
  it.each([
    ["a Some after it", "(if b then Other else Some(1))"],
    ["a Some before it", "(if b then Some(1) else Other)"],
  ])("is the union applied to the payload written: %s", (_what, expr) => {
    expect(operandErrors(expr, TRI_DEFS)).toEqual([
      'E0201 Operator "+" expects a number but got Tri(Int)',
    ]);
  });

  it("takes the parameter another value of the union decides, beside a None", () => {
    expect(operandErrors("[Other, t, None]", TRI_DEFS)).toEqual([
      'E0201 Operator "+" expects a number but got List(Tri(Int))',
    ]);
  });

  it.each([
    ["Somes whose payloads do not join", '[Other, Some(1), Some("x")]', "List(?)"],
    ["a None, which decides no parameter", "[Other, None]", "List(?)"],
  ])("decides no type beside %s", (_what, expr, type) => {
    expect(operandErrors(expr, TRI_DEFS)).toEqual([
      `E0201 Operator "+" expects a number but got ${type}`,
    ]);
  });

  it("names the applied union in a member's message, as a value of it does", () => {
    const messages = (expr: string) =>
      pointedErrorsOf(withReducer(TRI_DEFS, `n := ${expr}`)).map((e) => `${e.code} ${e.message}`);
    const reference = messages("t.get-or(7, 9)");
    expect(reference.map((m) => m.split(" ")[0])).toEqual(["E0108"]);
    expect(messages("(if b then Other else Some(1)).get-or(7, 9)")).toEqual(reference);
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
      [".get(1)", ["E0213"]],
    ]),
  )("$member through $receiver draws what it does on v", ({ receiver, member, codes }) => {
    const reference = messages(`v${member}`);
    expect(reference.map((m) => m.split(" ")[0])).toEqual(codes);
    expect(messages(`${receiver}${member}`)).toEqual(reference);
  });
});

describe("a value held inside one of several was written as any of the tags the others hold there", () => {
  const HELD = `type Slot = Some(Int) | Nope
type Pick = Some(Int) | None
slot b : Bool = true
slot o : Option(Int) = None
fn some-or(t: Bool, held: Option(Int)) = if t then {at: Some(1)} else {at: held}
fn some-or-none(t: Bool) = if t then {at: Some(1)} else {at: None}
fn none-or-some(t: Bool) = if t then {at: None} else {at: Some(1)}
fn somes(t: Bool) = if t then {at: Some(1)} else {at: Some(2)}
fn listed(t: Bool) = if t then [Some(1)] else [None]
fn empty-or(t: Bool) = if t then [] else [Some(1)]`;

  const landing = (type: string, start: string, rhs: string) =>
    errorsOf(withReducer(`${HELD}\nslot res : ${type} = ${start}`, `res := ${rhs}`)).map(
      (e) => `${e.code} ${e.message}`,
    );

  // `Slot` has no `None`, so only a value each of whose tags is a `Some` lands there.
  it.each([
    ["{at: Slot}", "{at: Nope}", "some-or-none(b)", "{at: Option(Int)}"],
    ["{at: Slot}", "{at: Nope}", "none-or-some(b)", "{at: Option(Int)}"],
    ["{at: Slot}", "{at: Nope}", "some-or(b, o)", "{at: Option(Int)}"],
    ["List(Slot)", "[]", "listed(b)", "List(Option(Int))"],
  ])("refuses, in a %s of `%s`, %s", (type, start, rhs, got) => {
    expect(landing(type, start, rhs)).toEqual([`E0201 Expected ${type} but got ${got}`]);
  });

  it.each([
    ["{at: Slot}", "{at: Nope}", "somes(b)"],
    ["{at: Pick}", "{at: None}", "some-or-none(b)"],
    ["{at: Pick}", "{at: None}", "none-or-some(b)"],
    ["List(Pick)", "[]", "listed(b)"],
    ["List(Slot)", "[]", "empty-or(b)"],
  ])("takes, in a %s of `%s`, %s", (type, start, rhs) => {
    expect(landing(type, start, rhs)).toEqual([]);
  });
});

describe("branches written as tags that several unions hold", () => {
  const LOADS = `type Loading = Idle | Busy
type Save = Idle | Busy | Failed(Text)
type Light = Red | Busy
type Paint = Red | Blue
slot load : Loading = Idle
slot save : Save = Idle
slot b : Bool = true
slot n : Int = 0`;
  const errorsIn = (body: string): string[] =>
    errorsOf(withReducer(LOADS, body)).map((e) => `${e.code} ${e.message}`);

  it.each([
    [
      "a let, then each of the unions",
      "let v = if b then Idle else Busy\n    load := v\n    save := v",
    ],
    ["List items", "for x in [Idle, Busy, Idle] { load := x; save := x }"],
    ["match arms", "let v = match save with | Failed(_) -> Idle | _ -> Busy\n    load := v"],
    ["an else-if", "let v = if b then Idle else if n > 0 then Busy else Idle\n    save := v"],
    ["a field of a record", "let r = if b then {at: Idle} else {at: Busy}\n    load := r.at"],
    [
      "a field of a record in a List, beside a number that widens",
      "for r in [{at: [Idle], n: 1}, {at: [Busy], n: 1.5}] { for x in r.at { load := x } }",
    ],
  ])("are a value of those unions: %s", (_what, body) => {
    expect(errorsIn(body)).toEqual([]);
  });

  it("are all there is to match on", () => {
    expect(
      errorsIn("let v = if b then Idle else Busy\n    n := match v with | Idle -> 1 | Busy -> 2"),
    ).toEqual([]);
  });

  it("are not a value of a union that lacks one of them", () => {
    expect(
      pointedErrorsOf(withReducer(LOADS, "let v = if b then Red else Busy\n    load := v")),
    ).toMatchObject([{ code: "E0201", text: "v" }]);
  });

  it("share no type where no union holds them all", () => {
    expect(errorsIn("let v = if b then Idle else Red")).toEqual([
      `E0201 ${apartMessage("Idle", "Red", "branch")}`,
    ]);
    expect(errorsIn("let v = if b then {at: Idle} else {at: Red}")).toEqual([
      `E0201 ${apartMessage("{at: Idle}", "{at: Red}", "branch")}`,
    ]);
    expect(errorsIn("let v = [Idle, Busy, Red]")).toEqual([
      `E0201 ${apartMessage("Idle | Busy", "Red", "item", 2)}`,
    ]);
  });
});
