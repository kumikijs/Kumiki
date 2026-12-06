import { describe, expect, it } from "vitest";
import { loadReducer } from "./helpers/module.ts";
import { withReducer } from "./helpers/programs.ts";

const TYPES = `type Outcome = Ok(Int) | Fail
type Pick = Some(Int) | Skip
type Maybe(T) = Some(T) | Gone`;

const SLOTS: Readonly<Record<string, readonly [type: string, start: string]>> = {
  o: ["Outcome", "Fail"],
  p: ["Pick", "Skip"],
  q: ["Maybe(Int)", "Gone"],
  m: ["Map(Text, Text)", "{}"],
};

const START: Readonly<Record<string, string>> = {
  Int: "0",
  Outcome: "Fail",
  Pick: "Skip",
  "Maybe(Int)": "Gone",
  "Option(Int)": "None",
  "List(Int)": "[]",
  "Map(Text, Text)": "{}",
};

const FAIL = { _tag: "Fail" };
const SKIP = { _tag: "Skip" };
const GONE = { _tag: "Gone" };
const some = (v: unknown) => ({ _tag: "Some", _0: v });
const ok = (v: unknown) => ({ _tag: "Ok", _0: v });

/** What `rhs` writes to a slot `res : type`, with each slot of `held` starting at its value. */
async function written(rhs: string, type: string, held: Readonly<Record<string, string>> = {}) {
  const slots = Object.entries(SLOTS).map(
    ([name, [t, start]]) => `slot ${name} : ${t} = ${held[name] ?? start}`,
  );
  const defs = [TYPES, ...slots, `slot res : ${type} = ${START[type]}`].join("\n");
  const reducer = await loadReducer(withReducer(defs, `res := ${rhs}`), "r");
  return reducer.apply({}, {}).slots.res;
}

describe("an Option or Result member on a variant of a program's own union", () => {
  it.each([
    ["get-or", "o.get-or(7)", "Int", 7],
    ["or", "o.or(Ok(3))", "Outcome", ok(3)],
    ["map", "o.map($1 + 1)", "Outcome", FAIL],
    ["filter", "p.filter($1 > 0)", "Pick", SKIP],
    ["map on a generic union", "q.map($1 + 1)", "Maybe(Int)", GONE],
    ["filter on a generic union", "q.filter($1 > 0)", "Maybe(Int)", GONE],
    ["flat-map", "o.flat-map(Ok($1 + 1))", "Outcome", FAIL],
    ["to-option", "o.to-option", "Option(Int)", { _tag: "None" }],
    ["to-list", "p.to-list", "List(Int)", []],
  ])(
    "%s on another variant answers as on None or Err: `%s`",
    {
      timeout: 30_000,
    },
    async (_member, rhs, type, expected) => {
      expect(await written(rhs, type)).toEqual(expected);
    },
  );

  it.each([
    ["get-or", "o.get-or(7)", "Int", { o: "Ok(2)" }, 2],
    ["or", "o.or(Ok(3))", "Outcome", { o: "Ok(2)" }, ok(2)],
    ["map", "o.map($1 + 1)", "Outcome", { o: "Ok(2)" }, ok(3)],
    ["filter", "p.filter($1 > 0)", "Pick", { p: "Some(5)" }, some(5)],
    ["map on a generic union", "q.map($1 + 1)", "Maybe(Int)", { q: "Some(2)" }, some(3)],
  ])(
    "%s reads the Some or Ok it holds: `%s`",
    {
      timeout: 30_000,
    },
    async (_member, rhs, type, held, expected) => {
      expect(await written(rhs, type, held)).toEqual(expected);
    },
  );

  // The runtime cannot tell a variant from a `Map(Text, _)` holding a "_tag" key, so the union
  // reading is decided where the receiver's type is known.
  it.each([
    ["map", `m.map($2 + "!")`, { _tag: "Fail!", k: "v!" }],
    ["filter", `m.filter($2 == "v")`, { k: "v" }],
  ])(
    "%s still reads a Map holding a _tag key as a Map: `%s`",
    {
      timeout: 30_000,
    },
    async (_member, rhs, expected) => {
      const held = { m: `{"_tag": "Fail", "k": "v"}` };
      expect(await written(rhs, "Map(Text, Text)", held)).toEqual(expected);
    },
  );
});
