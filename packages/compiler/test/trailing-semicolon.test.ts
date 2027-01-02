import { lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";

const defsOf = (src: string) => parse(lex(src)).defs;

const inReducer = (body: string): string => `reducer r on=ui.click(B) do= ${body}`;

// `%` stands where the `;` goes, in the width it has, so both readings have one position.
const BODIES: [place: string, src: string][] = [
  ["`do=`, at the end of the program", inReducer("n := 1; m := 2%")],
  ["`do=`, with a definition after it", `${inReducer("n := 1%")}\nslot n : Int = 0`],
  ["a block", inReducer("for x in xs { n := x% }")],
  ["a `then` without braces", inReducer("if c then n := 1% else n := 2%")],
  ["a `match` arm without braces", inReducer("match o with | Some(x) -> n := x% | None -> ()%")],
  ["a `for` without braces", inReducer("{ for x in xs n := x% }")],
];

describe("a `;` after the last statement", () => {
  it.each(BODIES)("changes nothing in %s", (_, src) => {
    expect(defsOf(src.replaceAll("%", ";"))).toEqual(defsOf(src.replaceAll("%", " ")));
  });

  it.each([
    ["after another `;`", "n := 1;; m := 2"],
    ["before the first statement", "; n := 1"],
  ])("is refused %s", (_, body) => {
    const src = inReducer(body);
    const at = src.lastIndexOf(";") + 1;
    expect(() => parse(lex(src))).toThrow(`1:${at}: Expected a statement, got \`;\``);
  });
});
