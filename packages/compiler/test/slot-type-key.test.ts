import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { compileOrFail, importModule, LOADABLE, loadApp } from "./helpers/module.ts";
import { withButtonApp } from "./helpers/programs.ts";

/** The key the compiled slot `s` of `defs` carries, compiled with `slotTypeKeys`. */
async function keyOf(defs: string): Promise<string | undefined> {
  const js = compileOrFail(withButtonApp(defs), { ...LOADABLE, slotTypeKeys: true });
  const { createApp } = await importModule<{ createApp: () => AppShape }>(js, "type-key");
  return createApp().slots.s?.typeKey;
}

describe("the key of a slot's type, which a hot update compares", () => {
  it.each<{ change: string; before: string; after: string }>([
    {
      change: "the variants of its union",
      before: "type F = All | Active\nslot s : F = All",
      after: "type F = Everything | Done\nslot s : F = Everything",
    },
    {
      change: "a variant's payload",
      before: "type F = All | Has(Int)\nslot s : F = All",
      after: "type F = All | Has(Text)\nslot s : F = All",
    },
    {
      change: "a field of its record",
      before: "type P = {x: Int}\nslot s : P = {x: 0}",
      after: "type P = {x: Int, y: Int}\nslot s : P = {x: 0, y: 0}",
    },
    {
      change: "the type an alias it reads stands for",
      before: "type C = Int\nslot s : C = 0",
      after: 'type C = Text\nslot s : C = ""',
    },
    {
      change: "a type it reads only through another",
      before: "type P = {at: C}\ntype C = Int\nslot s : P = {at: 0}",
      after: 'type P = {at: C}\ntype C = Text\nslot s : P = {at: ""}',
    },
    {
      change: "the argument of a generic it applies",
      before: "type Box(T) = {v: T}\nslot s : Box(Int) = {v: 0}",
      after: 'type Box(T) = {v: T}\nslot s : Box(Text) = {v: ""}',
    },
    {
      change: "the element of a built-in it applies",
      before: "slot s : List(Int) = []",
      after: "slot s : List(Text) = []",
    },
    {
      change: "a payload of its recursive type",
      before: "type T = Leaf | Node(T, Int)\nslot s : T = Leaf",
      after: "type T = Leaf | Node(T, Text)\nslot s : T = Leaf",
    },
  ])("changes with $change", async ({ before, after }) => {
    const [a, b] = [await keyOf(before), await keyOf(after)];
    expect(a).toBeTypeOf("string");
    expect(b).toBeTypeOf("string");
    expect(a).not.toBe(b);
  });

  it.each<{ change: string; before: string; after: string }>([
    {
      change: "nothing, for a recursive type",
      before: "type T = Leaf | Node(T, Int)\nslot s : T = Leaf",
      after: "type T = Leaf | Node(T, Int)\nslot s : T = Leaf",
    },
    {
      change: "nothing, for a type that recurs twice in a variant",
      before: "type T = Leaf | Node(T, T)\nslot s : T = Leaf",
      after: "type T = Leaf | Node(T, T)\nslot s : T = Leaf",
    },
    {
      change: "nothing, for a generic that applies itself to a bigger argument",
      before: "type G(T) = Nil | Cons(T, G(List(T)))\nslot s : G(Int) = Nil",
      after: "type G(T) = Nil | Cons(T, G(List(T)))\nslot s : G(Int) = Nil",
    },
    {
      change: "the order of its variants",
      before: "type F = All | Active\nslot s : F = All",
      after: "type F = Active | All\nslot s : F = All",
    },
    {
      change: "the order of its record's fields",
      before: "type P = {x: Int, y: Int}\nslot s : P = {x: 0, y: 0}",
      after: "type P = {y: Int, x: Int}\nslot s : P = {x: 0, y: 0}",
    },
    {
      change: "the name of the alias it reads",
      before: "type C = Int\nslot s : C = 0",
      after: "type D = Int\nslot s : D = 0",
    },
    {
      change: "a refinement on it",
      before: "slot s : Int = 0",
      after: "slot s : Int where between(0, 5) = 0",
    },
    {
      change: "whether it is nominal",
      before: "type C = Int\nslot s : C = 0",
      after: "type C = nominal Int\nslot s : C = 0",
    },
  ])("stays the same with $change", async ({ before, after }) => {
    const a = await keyOf(before);
    expect(a).toBeTypeOf("string");
    expect(await keyOf(after)).toBe(a);
  });

  it("is left out of a module compiled without slotTypeKeys", async () => {
    const app = await loadApp<AppShape>(withButtonApp("slot s : Int = 0"));
    expect(app.slots.s).not.toHaveProperty("typeKey");
  });
});
