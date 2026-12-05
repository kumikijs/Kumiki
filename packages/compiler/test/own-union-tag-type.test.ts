import { describe, expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const UNIONS = `type Pt = Pt(Float) | Origin
type Tagged(A) = Tag(A) | Untagged
type Pair(A, B) = Both(A, B) | Neither
type L(A) = Nil | Cons(A, L(A))
type Mark = Hit(Float) | Miss
type Shot = Hit(Float) | Wide
slot n : Int = 0`;

/** The messages `n := <expr> + 1` draws: the operand's type is what `+` names when it is no number. */
const operandErrors = (expr: string): string[] =>
  errorsOf(withReducer(UNIONS, `n := ${expr} + 1`)).map((e) => `${e.code} ${e.message}`);

const notANumber = (type: string): string[] => [
  `E0201 Operator "+" expects a number but got ${type}`,
];

describe("a variant written where no type is declared is a value of the union that declares its tag", () => {
  it.each([
    ["a tag with a payload", "Pt(1.5)", "Pt"],
    ["a tag without one", "Origin", "Pt"],
    ["a generic union's tag, its parameter read off the payload", "Tag(1.5)", "Tagged(Float)"],
    ["a generic union's tag that decides no parameter", "Untagged", "Tagged(?)"],
    ["a tag deciding one parameter of two", 'Both("a", Nil)', "Pair(Text, L(?))"],
    ["a recursive generic union's tag", "Cons(1, Cons(2.5, Nil))", "L(Float)"],
    ["a generic union's tag over Text", 'Tag("a")', "Tagged(Text)"],
  ])("%s", (_what, expr, type) => {
    expect(operandErrors(expr)).toEqual(notANumber(type));
  });

  it.each([
    ["a tag two unions declare", "Hit(1.5)"],
    ["a tag written with fewer payloads than it declares", "Both(1)"],
  ])("decides no type for %s", (_what, expr) => {
    expect(operandErrors(expr).filter((m) => m.includes('Operator "+"'))).toEqual([]);
  });
});
