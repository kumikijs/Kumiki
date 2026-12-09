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
  ["a Map key", 'slot m : Map(Time, Text) = {@: "x"}'],
];

const VALUES = ["now", "true", "false"] as const;

const valueMessage = (keyword: string): string =>
  `\`${keyword}\` is a value and takes no parentheses — write \`${keyword}\``;

const NULL_MESSAGE = "`null` takes no parentheses, and is not a value — Kumiki has no null";

/** `defs` with `@` replaced by the call, as the start of a program, and the parse error expected at its `(`. */
function called(defs: string, keyword: string, args = "()") {
  const linesTo = defs.slice(0, defs.indexOf("@")).split("\n");
  const col = (linesTo.at(-1)?.length ?? 0) + keyword.length + 1;
  const source = withApp(`${defs.replace("@", `${keyword}${args}`)}\ntile Other = text("x")`);
  return { source, at: `Parse error at ${linesTo.length}:${col}:` };
}

/** Clauses that read `true` or `false` themselves, as a literal, rather than as an expression. */
const BOOL_CLAUSES: readonly (readonly [clause: string, defs: string, other: string])[] = [
  [
    "a tile's scroll-restoration",
    'tile App\n    scroll-restoration = @\n    = text("x")',
    "scroll-restoration expects a boolean literal (true or false)",
  ],
  [
    "a property-test's shrink",
    [
      "slot n : Int = 0",
      "reducer inc on=ui.click(App) do= n := n + 1",
      'tile App = button(text="+1", onClick=inc)',
      "test rt = property-test",
      "  for-all   = {k: Int}",
      "  given     = {slots: {n: k}, event: {type: ui.click, target: App}}",
      "  invariant = run-reducer(inc).slots.n == k + 1",
      "  shrink    = @",
    ].join("\n"),
    'property-test "rt" shrink must be true/false',
  ],
];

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

  it.each(
    BOOL_CLAUSES.flatMap(([clause, defs]) => ["true", "false"].map((kw) => [kw, clause, defs])),
  )("`%s()` in %s, read as a literal, is the same parse error", (kw, _clause, defs) => {
    const { source, at } = called(defs, kw);
    expect(() => parsed(source)).toThrow(`${at} ${valueMessage(kw)}`);
  });

  it.each(BOOL_CLAUSES)("`now()` in %s is still not a Bool literal", (_clause, defs, other) => {
    expect(() => parsed(called(defs, "now").source)).toThrow(other);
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
