import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadApp, loadReducer } from "./helpers/module.ts";
import { withReducer } from "./helpers/programs.ts";

/** A type for the field `__proto__`, two literals of it, and the values the runtime holds for them. */
type Field = { of: string; type: string; a: string; heldA: unknown; b: string; heldB: unknown };

const FIELDS: Field[] = [
  { of: "an Int", type: "Int", a: "7", heldA: 7, b: "8", heldB: 8 },
  // An object, unlike an `Int`, is one a plain `"__proto__":` key would make the prototype.
  {
    of: "a Map",
    type: "Map(Text, Int)",
    a: '{"a": 1}',
    heldA: { a: 1 },
    b: '{"b": 2}',
    heldB: { b: 2 },
  },
];

/** `{__proto__: value, n: 1}`, a record literal with a field named `__proto__`. */
const literal = (value: string): string => `{__proto__: ${value}, n: 1}`;

/**
 * A record type with a field `__proto__` of `type`, a slot `rec` of it starting at the literal of
 * `init`, and a `Bool` slot to compare into. A reducer reads `rec` from the app's live slots, so it
 * reads that literal.
 */
const defs = (type: string, init: string): string => `type R = {__proto__: ${type}, n: Int}
slot rec : R = ${literal(init)}
slot same : Bool = false`;

/** The field `__proto__` of `value` when it holds one of its own, and the prototype it was built with. */
const protoField = (value: unknown): { own: unknown; prototype: unknown } => {
  const record = value as Record<string, unknown>;
  return {
    own: Object.hasOwn(record, "__proto__") ? record.__proto__ : "no own field",
    prototype: Object.getPrototypeOf(record),
  };
};

describe.each(
  FIELDS,
)("a record literal holds a field named __proto__ of $of as a field", (field) => {
  const program = (body: string): string => withReducer(defs(field.type, field.a), body);

  it("in a slot's initial value", async () => {
    const app = await loadApp<AppShape>(program("same := false"));
    const rec = app.slots.rec?.value;
    expect(protoField(rec)).toEqual({ own: field.heldA, prototype: Object.prototype });
  });

  it("in a reducer's write", async () => {
    const r = await loadReducer(program(`rec := {__proto__: ${field.b}, n: 2}`), "r");
    const rec = r.apply({}, {}).slots.rec;
    expect(protoField(rec)).toEqual({ own: field.heldB, prototype: Object.prototype });
  });

  it.each<[string, string, string, boolean]>([
    ["the slot and a literal holding the same field", "rec", literal(field.a), true],
    ["the slot and a literal that differ in it", "rec", literal(field.b), false],
    ["two literals that differ in it", literal(field.a), literal(field.b), false],
  ])("== compares it, for %s", async (_, left, right, equal) => {
    const r = await loadReducer(program(`same := ${left} == ${right}`), "r");
    expect(r.apply({}, {}).slots.same).toBe(equal);
  });
});
