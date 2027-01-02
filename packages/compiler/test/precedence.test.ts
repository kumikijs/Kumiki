import { type Expr, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";

/** What `written` parses to, without the positions its tokens stand at. */
function shapeOf(written: string): unknown {
  const fn = parse(lex(`fn f(a: Int, b: Int, c: Int, p: Bool, q: Bool) -> Int = ${written}`))
    .defs[0];
  if (fn?.kind !== "FnDef") throw new Error(`no fn in ${written}`);
  const body: Expr = fn.body;
  return JSON.parse(
    JSON.stringify(body, (k, v) => (k === "pos" || k === "namePos" ? undefined : v)),
  );
}

describe("operator precedence", () => {
  it.each([
    ["a member binds tighter than a prefix", "-a.abs", "-(a.abs)"],
    ["a prefix binds tighter than `*`", "-a * b", "(-a) * b"],
    ["`!` negates one operand", "!p && q", "(!p) && q"],
    ["`not` is `!`", "not p && q", "(not p) && q"],
    ["`*`, `/` and `%` bind tighter than `+` and `-`", "a + b * c", "a + (b * c)"],
    ["`-` and `+` read from the left", "a - b + c", "(a - b) + c"],
    ["`/` and `*` read from the left", "a / b * c", "(a / b) * c"],
    ["`+` binds tighter than a comparison", "a + b < c", "(a + b) < c"],
    ["a comparison binds tighter than `&&`", "a < b && b < c", "(a < b) && (b < c)"],
    ["`&&` binds tighter than `||`", "p || q && p", "p || (q && p)"],
  ])("%s: %s", (_, written, read) => {
    expect(shapeOf(written)).toEqual(shapeOf(read));
  });
});

describe("a negative literal is one operand", () => {
  it.each([
    ["a member", "-5.abs", "(-5).abs"],
    ["a member of a Float", "-2.5.round", "(-2.5).round"],
    ["a member with an argument", "-2.pow(2)", "(-2).pow(2)"],
    ["each member after it", "-5.abs.show", "((-5).abs).show"],
    ["a second sign before it", "--5.abs", "-((-5).abs)"],
    ["an argument of its own", "a.max(-5.abs)", "a.max((-5).abs)"],
    ["the right of an operator", "a + -5.abs", "a + ((-5).abs)"],
  ])("under %s: %s", (_, written, read) => {
    expect(shapeOf(written)).toEqual(shapeOf(read));
  });

  it.each([
    ["set apart from its digits", "- 5.abs", "-(5.abs)"],
    ["between two operands", "a -5.abs", "a - (5.abs)"],
  ])("and a `-` %s is not its sign: %s", (_, written, read) => {
    expect(shapeOf(written)).toEqual(shapeOf(read));
  });

  it("asks for the digits after its point, sign included", () => {
    expect(() => shapeOf("-5.")).toThrow('write "-5.0"');
  });
});
