import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadApp, loadReducer } from "./helpers/module.ts";
import { withButtonApp } from "./helpers/programs.ts";

/** A record type with a field named `__proto__`, a slot of it, and a `Bool` slot to compare into. */
const DEFS = `type R = {__proto__: Int, n: Int}
slot r : R = {__proto__: 7, n: 1}
slot same : Bool = false`;

const program = (body = "same := false"): string =>
  withButtonApp(`${DEFS}\nreducer go on=ui.click(B) do= ${body}`);

/** `{__proto__: proto, n: 1}` as the runtime holds it: `JSON.parse` defines `__proto__` as a field. */
const held = (proto: number): Record<string, unknown> =>
  JSON.parse(`{"__proto__": ${proto}, "n": 1}`);

/** The field `__proto__` of `value` when it holds one of its own, and the prototype it was built with. */
const protoField = (value: unknown): { own: unknown; prototype: unknown } => {
  const record = value as Record<string, unknown>;
  return {
    own: Object.hasOwn(record, "__proto__") ? record.__proto__ : "no own field",
    prototype: Object.getPrototypeOf(record),
  };
};

describe("a record literal holds a field named __proto__ as a field", () => {
  it("in a slot's initial value", async () => {
    const app = await loadApp<AppShape>(program());
    expect(protoField(app.slots.r?.value)).toEqual({ own: 7, prototype: Object.prototype });
  });

  it("in a reducer's write", async () => {
    const go = await loadReducer(program("r := {__proto__: 8, n: 2}"), "go");
    const r = go.apply({ r: held(7), same: false }, {}).slots.r;
    expect(protoField(r)).toEqual({ own: 8, prototype: Object.prototype });
  });

  it.each<[string, number, boolean]>([
    ["differs", 8, false],
    ["is the same", 7, true],
  ])("where the field %s, == compares it", async (_, proto, equal) => {
    const go = await loadReducer(program(`same := r == {__proto__: ${proto}, n: 1}`), "go");
    expect(go.apply({ r: held(7), same: !equal }, {}).slots.same).toBe(equal);
  });
});
