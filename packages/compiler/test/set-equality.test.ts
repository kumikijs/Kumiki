import { describe, expect, it } from "vitest";
import { apartMessage, summariesOf } from "./helpers/diagnostics.ts";
import { loadApp, type ReducerShape } from "./helpers/module.ts";
import { withReducer } from "./helpers/programs.ts";

const DEFS = `type Ids = Set(Int)
type Pick = Of(Set(Int), Text) | Nothing
slot none : Set(Text)         = []
slot one  : Ids               = [1]
slot some : Option(Set(Int))  = Some([1])
slot rec  : {ids: Set(Int), xs: List(Int)} = {ids: [1], xs: [1]}
slot sets : List(Set(Int))    = [[1], []]
slot by   : Map(Set(Int), Set(Int)) = {([1]): [2]}
slot pick : Pick              = Of([1], "a")
slot xs   : List(Int)         = [1]
slot b    : Bool              = true
slot got  : List(Bool)        = []`;

type App = { slots: Record<string, { value: unknown }>; reducers: ReducerShape[] };

/** What each of `comparisons` answers in a reducer, on the slots as they are declared. */
async function answers(...comparisons: string[]): Promise<unknown> {
  const app = await loadApp<App>(withReducer(DEFS, `got := [${comparisons.join(", ")}]`));
  const live = Object.fromEntries(Object.entries(app.slots).map(([name, s]) => [name, s.value]));
  return app.reducers[0]?.apply(live, {}).slots.got;
}

describe("a list literal compared with a Set", () => {
  it.each([
    ["an empty Set", "none == []", "one == []"],
    ["a Set, written on the left", "[1] == one", "[2] == one"],
    ["a Set, whatever the order and the repeats", "one.add(2) == [2, 1, 2]", "one == [1, 2]"],
    ["an Option's payload", "some == Some([1])", "some == Some([2])"],
    [
      "a record's field, beside a List's",
      "rec == {ids: [1], xs: [1]}",
      "rec == {ids: [], xs: [1]}",
    ],
    ["a List's item", "sets == [[1], []]", "sets == [[], [1]]"],
    ["a Map's key and value", "by == {([1]): [2]}", "by == {([1]): [1]}"],
    ["a variant's payload", 'pick == Of([1], "a")', 'pick == Of([], "a")'],
    ["a tuple's item", "(one, xs) == ([1], [1])", "(one, xs) == ([2], [1])"],
    ["each branch of an if", "one == (if b then [1] else [])", "one == (if b then [] else [1])"],
    ["the body of a let", "one == (let x = 1 in [x])", "one == (let x = 2 in [x])"],
    ["what a fragment is handed", "sets.contains([1])", "sets.filter($1 == [2]).length == 1"],
  ])("is read as %s", async (_what, same, other) => {
    expect(await answers(same, other)).toEqual([true, false]);
  });

  it("is the negation with !=", async () => {
    expect(await answers("one != [1]", "one != [2]")).toEqual([false, true]);
  });

  it("stays a List beside a List", async () => {
    expect(await answers("xs == [1]", "xs == [1, 1]")).toEqual([true, false]);
  });
});

describe("a Set compared with a value that is a List", () => {
  const compared = (expr: string): string[] => summariesOf(withReducer(DEFS, `b := ${expr}`));
  const refused = (op: string, left: string, right: string): string =>
    `E0201 Operator "${op}" cannot compare ${left} with ${right}: a Set is equal to no List — compare it with the List's .to-set`;

  it.each([
    ["one == xs", "==", "Ids", "List(Int)"],
    ["xs != one", "!=", "List(Int)", "Ids"],
    ["none == sets.map($1.size)", "==", "Set(Text)", "List(Int)"],
    ["one == (if b then [1] else xs)", "==", "Ids", "List(Int)"],
  ])("refuses %s", (expr, op, left, right) => {
    expect(compared(expr)).toEqual([refused(op, left, right)]);
  });

  it("takes the List as a Set", () => {
    expect(compared("one == xs.to-set")).toEqual([]);
  });
});

describe("a list literal beside a Set in one value", () => {
  it.each([
    ["a branch", "(if b then [3, 3] else one).size"],
    ["an arm", "(match some with | Some(_) -> [3, 3] | None -> one).size"],
    ["a List's item", "[[3, 3], one, [4, 4]][2].size"],
    ["a Map's value", '{("a"): one, ("b"): [3, 3]}["b"].size'],
    ["a field", "(if b then {s: [3, 3]} else {s: one}).s.size"],
  ])("is a Set as %s", async (_what, size) => {
    expect(await answers(`${size} == 1`)).toEqual([true]);
  });

  it("does not make a List beside them one", () => {
    expect(summariesOf(withReducer(DEFS, "let v = [[3], one, xs]; b := false"))).toEqual([
      `E0201 ${apartMessage("Set(Int)", "List(Int)", "item", 2)}`,
    ]);
  });
});

it("asks whether a Set is empty", async () => {
  expect(await answers("none.is-empty", "one.is-empty()", "[1].to-set.is-empty")).toEqual([
    true,
    false,
    false,
  ]);
});
