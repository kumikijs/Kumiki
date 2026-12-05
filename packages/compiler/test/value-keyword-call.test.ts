import { lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const parsed = (src: string) => parse(lex(src));

/** The first line of a program, with `@` standing where the keyword call is written. */
const POSITIONS: readonly (readonly [where: string, line: string])[] = [
  ["a slot's value", "slot v : Time = @"],
  ["a fn's body", "fn stamp() -> Time = @"],
  ["a reducer's last statement", "reducer touch on=ui.click(App) do= v := @"],
  ["an argument", 'tile App = text("at: " + @.show)'],
  ["a list item", "slot vs : List(Time) = [@]"],
  ["a record field", "slot r : {at: Time} = {at: @}"],
  ["an if's then branch", "slot v : Time = if c then @ else now"],
  ["a member's receiver", "slot d : Int = @.to-ms"],
];

const VALUES = ["now", "true", "false"] as const;

const valueMessage = (keyword: string): string =>
  `\`${keyword}\` is a value and takes no parentheses — write \`${keyword}\``;

const NULL_MESSAGE = "`null` takes no parentheses, and is not a value — Kumiki has no null";

/** `line` with `@` replaced by `call`, as line 1 of a program, and the parse error expected at its `(`. */
function called(line: string, keyword: string, args = "()") {
  const at = line.indexOf("@");
  const source = withApp(`${line.replace("@", `${keyword}${args}`)}\ntile Other = text("x")`);
  const col = at + keyword.length + 1;
  return { source, at: `Parse error at 1:${col}:` };
}

describe("a value keyword written with parentheses", () => {
  it.each(
    POSITIONS.flatMap(([where, line]) => VALUES.map((kw) => [kw, where, line] as const)),
  )("`%s()` in %s is a parse error at the `(` that names the keyword", (kw, _where, line) => {
    const { source, at } = called(line, kw);
    expect(() => parsed(source)).toThrow(`${at} ${valueMessage(kw)}`);
  });

  it.each(POSITIONS)("`null()` in %s says null is not a value either", (_where, line) => {
    const { source, at } = called(line, "null");
    expect(() => parsed(source)).toThrow(`${at} ${NULL_MESSAGE}`);
  });

  it.each([
    ["now", "(1)"],
    ["true", "(x)"],
    ["false", '("a", "b")'],
  ])("`%s%s` is the same parse error as with no argument", (kw, args) => {
    const { source, at } = called("slot v : Time = @", kw, args);
    expect(() => parsed(source)).toThrow(`${at} ${valueMessage(kw)}`);
  });
});

describe("the keywords written without parentheses", () => {
  it.each([
    ["the bare keyword", "slot at : Time = now"],
    ["`Time.now()`, the call with its type's name", "slot at : Time = Time.now()"],
    ["`Time.now`", "slot at : Time = Time.now"],
    ["a member call on `now`", 'slot y : Text = now.format("yyyy")'],
    ["the Bool values in a list", "slot bs : List(Bool) = [true, false]"],
    ["`now` as a Map key", 'slot m : Map(Time, Text) = {now: "start"}'],
  ])("%s still checks", (_what, line) => {
    expect(errorsOf(withApp(`${line}\ntile App = text("x")`))).toEqual([]);
  });
});
