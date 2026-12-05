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

/** A recursive group whose two types the new code moves a name between. */
const GROUP = {
  before: "type A = Leaf | N(B)\ntype B = Tip | M(A)\nslot s : A = Leaf",
  after: "type C = Leaf | N(A)\ntype A = Tip | M(A)\nslot s : C = Leaf",
};

/** A generic whose recursion branches, so it has more applications than a key can visit. */
const BRANCHING = "type G(T) = Nil | Two(G(List(T)), G(Option(T)))";

/**
 * A chain of `depth` types named `<prefix>0`, `<prefix>1`, …, each reading the next one twice,
 * whose last type `<prefix><depth>` stands for `last`, and a slot `s` of the first.
 */
function chain(prefix: string, depth: number, last = "Int"): string {
  const types = Array.from(
    { length: depth },
    (_, i) => `type ${prefix}${i} = {a: Option(${prefix}${i + 1}), b: Option(${prefix}${i + 1})}`,
  );
  return [
    ...types,
    `type ${prefix}${depth} = ${last}`,
    `slot s : ${prefix}0 = {a: None, b: None}`,
  ].join("\n");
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
      change: "the name of a variant with a payload",
      before: "type F = All | Has(Int)\nslot s : F = All",
      after: "type F = All | Holds(Int)\nslot s : F = All",
    },
    {
      change:
        "the order of a variant's payloads, which counts, unlike the order of fields or variants",
      before: "type F = Empty | Pair(Int, Text)\nslot s : F = Empty",
      after: "type F = Empty | Pair(Text, Int)\nslot s : F = Empty",
    },
    {
      change: "a field of its record",
      before: "type P = {x: Int}\nslot s : P = {x: 0}",
      after: "type P = {x: Int, y: Int}\nslot s : P = {x: 0, y: 0}",
    },
    {
      change: "the name of a field",
      before: "type P = {x: Int}\nslot s : P = {x: 0}",
      after: "type P = {y: Int}\nslot s : P = {y: 0}",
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
      change: "the order of a built-in's arguments",
      before: "slot s : Map(Text, Int) = {}",
      after: "slot s : Map(Int, Text) = {}",
    },
    {
      change: "whether a type recurs through a built-in's argument or around the built-in",
      before: "type T = Leaf | N(T)\nslot s : List(T) = []",
      after: "type U = List(V)\ntype V = Leaf | N(U)\nslot s : U = []",
    },
    {
      change: "a payload of its recursive type",
      before: "type T = Leaf | Node(T, Int)\nslot s : T = Leaf",
      after: "type T = Leaf | Node(T, Text)\nslot s : T = Leaf",
    },
    {
      change: "which type of a recursive group a name stands for",
      ...GROUP,
    },
    {
      change: "which type of a generic recursive group a name stands for",
      before: "type A(T) = Leaf | N(B(T), T)\ntype B(T) = Tip | M(A(T), T)\nslot s : A(Int) = Leaf",
      after: "type C(T) = Leaf | N(A(T), T)\ntype A(T) = Tip | M(A(T), T)\nslot s : C(Int) = Leaf",
    },
    {
      change: "which type of a recursive group an alias it reads stands for",
      before: "type S = A\ntype A = Leaf | N(B)\ntype B = Tip | M(A)\nslot s : S = Leaf",
      after: "type S = Leaf | N(A)\ntype A = Tip | M(A)\nslot s : S = Leaf",
    },
    {
      change: "the argument of a type too big to compare by its structure",
      before: `${BRANCHING}\nslot s : G(Int) = Nil`,
      after: `${BRANCHING}\nslot s : G(Text) = Nil`,
    },
    {
      change:
        "the name of a type, in a type too big to compare by its structure: a chain of types that each read the next twice, whose last reads the first",
      before: chain("T", 14, "Leaf | Back(T0)"),
      after: chain("U", 14, "Leaf | Back(U0)"),
    },
    {
      change: "the definition of a type too big to compare by its structure",
      before: `${BRANCHING}\nslot s : G(Int) = Nil`,
      after: "type G(T) = Empty | Two(G(List(T)), G(Option(T)))\nslot s : G(Int) = Empty",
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
      change: "nothing, for a type too big to compare by its structure",
      before: `${BRANCHING}\nslot s : G(Int) = Nil`,
      after: `${BRANCHING}\nslot s : G(Int) = Nil`,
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
      change: "the name of a recursive type",
      before: "type T = Leaf | Node(T, Int)\nslot s : T = Leaf",
      after: "type U = Leaf | Node(U, Int)\nslot s : U = Leaf",
    },
    {
      change: "an alias between a recursive type and where it recurs",
      before: "type T = Leaf | Node(T, Int)\nslot s : T = Leaf",
      after: "type T = Leaf | Node(U, Int)\ntype U = T\nslot s : T = Leaf",
    },
    {
      change: "a record type it reads at two depths written out instead of named",
      before: "type T = Leaf | N(W, List(W))\ntype W = {w: T}\nslot s : T = Leaf",
      after: "type T = Leaf | N({w: T}, List({w: T}))\nslot s : T = Leaf",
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

  it("stays short, and the same when every name changes, for a chain of twenty types that each read the next twice", async () => {
    const key = await keyOf(chain("T", 20));
    expect(key?.length).toBeLessThanOrEqual(22);
    expect(await keyOf(chain("U", 20))).toBe(key);
  });

  it("is left out of a module compiled without slotTypeKeys", async () => {
    const app = await loadApp<AppShape>(withButtonApp("slot s : Int = 0"));
    expect(app.slots.s).not.toHaveProperty("typeKey");
  });
});
