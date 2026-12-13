import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadApp, loadReducer } from "./helpers/module.ts";
import { withReducer } from "./helpers/programs.ts";

/** A type for the slot `__proto__`, its initial value, and the value the runtime holds for it. */
type Slot = { of: string; type: string; init: string; held: unknown };

const SLOTS: Slot[] = [
  { of: "an Int", type: "Int", init: "7", held: 7 },
  // An object, unlike an `Int`, is one a plain `"__proto__":` key would make the prototype.
  { of: "a Map", type: "Map(Text, Int)", init: '{"a": 1}', held: { a: 1 } },
];

/** `table`'s own `__proto__` entry, and the prototype it was built with. */
const protoEntry = (table: Record<string, unknown>): { own: unknown; prototype: unknown } => ({
  own: Object.hasOwn(table, "__proto__") ? table.__proto__ : "no own entry",
  prototype: Object.getPrototypeOf(table),
});

describe.each(SLOTS)("a slot named __proto__ of $of is a slot", (slot) => {
  const program = withReducer(
    `slot __proto__ : ${slot.type} = ${slot.init}`,
    "__proto__ := __proto__",
  );

  it("in the app's slot table", async () => {
    const app = await loadApp<AppShape>(program);
    const { own, prototype } = protoEntry(app.slots);
    expect({ value: (own as { value?: unknown }).value, prototype }).toEqual({
      value: slot.held,
      prototype: Object.prototype,
    });
  });

  it("in the app's live values", async () => {
    const app = await loadApp<AppShape>(program);
    expect(protoEntry(app.live ?? {})).toEqual({ own: slot.held, prototype: Object.prototype });
  });
});

describe("a reducer's write to a slot named __proto__ is an entry of its result", () => {
  const defs = "type R = {n: Int}\nslot __proto__ : R = {n: 0}";

  it.each([
    ["the whole slot", "__proto__ := {n: 2}"],
    ["one of its fields", "__proto__.n := 2"],
  ])("writing %s", async (_, body) => {
    const r = await loadReducer(withReducer(defs, body), "r");
    expect(protoEntry(r.apply({}, {}).slots)).toEqual({
      own: { n: 2 },
      prototype: Object.prototype,
    });
  });
});
