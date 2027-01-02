import { lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";

const defsOf = (src: string) => parse(lex(src)).defs;

const inReducer = (body: string): string => `reducer r on=ui.click(B) do= ${body}`;
const inFn = (body: string): string => `fn f() -> Int = ${body}`;
const inTile = (body: string): string => `tile T = ${body}`;
const inApp = (clauses: string): string => `app A ${clauses}`;

// `%` stands where the comma goes, in the width the comma has, so both readings have one position.
const LISTS: [list: string, src: string][] = [
  ["a list literal", "slot xs : List(Int) = [1, 2%]"],
  ["a list literal of one", "slot xs : List(Int) = [1%]"],
  ["a record literal", "slot r : R = {a: 1, b%}"],
  ["a Map literal", 'slot m : M = {"a": 1, "b": 2%}'],
  ["a tuple", "slot t : Tuple(Int, Int) = (1, 2%)"],
  ["the arguments of a call", inFn("add(1, 2%)")],
  ["the arguments of a method", inFn('s.replace("a", "b"%)')],
  ["the fields of a `.copy`", inFn("r.copy(a=1, b=2%)")],
  ["the binds of a pattern", inFn("match p with | At(x, y%) -> x")],
  ["a tuple pattern", inFn("match p with | (x, y%) -> x")],
  ["a record type", "type R = {a: Int, b: Text%}"],
  ["the payloads of a variant", "type U = At(Int, Int%) | Nowhere"],
  ["type arguments", "type M = Map(Text, Int%)"],
  ["the arguments of a predicate", "type P = Int where between(1, 9%)"],
  ["the parameters of a type", "type Pair(A, B%) = {a: A, b: B}"],
  ["the parameters of a fn", "fn add(a: Int, b: Int%) -> Int = a + b"],
  ["the arguments of an `emit`", inReducer("emit go(1, 2%)")],
  ["the arguments of an `emit` in an expression", inReducer("id := emit go(1, 2%)")],
  ["the binds of an event", "reducer r on=load.ok($a, $b%) do= x := $a"],
  ["the clauses of a timer", "reducer r on=timer(1s, name=tick%) do= x := 1"],
  ["the arguments of a tile", inTile('column(text("a"), text("b")%)')],
  ["a props block", inTile('text("a") {size: md, weight: bold%}')],
  ["a `when`", inTile('when(x, text("a")%)')],
  ["a `linear` retry", "effect e cap=c.d in=Int out=Int retry=linear(3, 1s%)"],
  ["an `exponential` retry", "effect e cap=c.d in=Int out=Int retry=exponential(3, 1s, 2%)"],
  ["`caps`", inApp("caps=[http.get, http.post%] routes={} init=[]")],
  ["`routes`", inApp('caps=[] routes={"/" -> H, "/404" -> N%} init=[]')],
  ["`init`", inApp("caps=[] routes={} init=[load(), go(1)%]")],
  ["a theme", 'theme T = {gap: "1", colors: {a: "red"%}%}'],
  [
    "the values of a property test",
    "test p = property-test for-all={a: Int, b: Int%} given={slots: {n: a}} invariant= a == b",
  ],
];

describe("a comma after the last item of a list", () => {
  it.each(LISTS)("changes nothing in %s", (_, src) => {
    const without = defsOf(src.replaceAll("%", " "));
    expect(without).toHaveLength(1);
    expect(defsOf(src.replaceAll("%", ","))).toEqual(without);
  });

  it.each(LISTS)("is refused by name when another follows it in %s", (_, src) => {
    const at = src.indexOf("%");
    const doubled = `${src.slice(0, at)},,${src.slice(at + 1).replaceAll("%", "")}`;
    expect(() => parse(lex(doubled))).toThrow(
      `Parse error at 1:${at + 2}: This \`,\` has no item before it: write one \`,\` after each`,
    );
  });

  it.each([
    ["a list literal", "slot xs : List(Int) = [, 1]", 24],
    ["an empty list", "slot xs : List(Int) = [,]", 24],
    ["the arguments of a tile", 'tile T = column(, text("a"))', 17],
  ])("is refused by name before the first one in %s", (_, src, col) => {
    expect(() => parse(lex(src))).toThrow(`1:${col}: This \`,\` has no item before it`);
  });

  it.each([
    "(1, 2 3)",
    "(1, 2 3, 4)",
    "(1, 2, 3 4)",
  ])("is wanted between the items of %s", (tuple) => {
    expect(() => parse(lex(`fn f() = ${tuple}`))).toThrow("Expected `,` or `)`");
  });

  it("does not make a tuple of one value", () => {
    expect(() => parse(lex("slot t : Int = (1,)"))).toThrow(
      "Parse error at 1:16: A tuple holds two values or more: write one without the `,`",
    );
  });

  it("closes lists that are each on lines of their own", () => {
    const src = `tile T = column(
  text("a"),
  row(
    text("b"),
    text("c"),
  ) {
    gap: sm,
    align: center,
  },
)`;
    const without = src.replaceAll(/,(?=\n\s*[)}])/g, " ");
    expect(without).not.toBe(src);
    expect(defsOf(src)).toEqual(defsOf(without));
  });
});
