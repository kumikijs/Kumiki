import { _stdlib, type GenDesc, KumikiPanic, type ReducerSpec } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";

/** A seeded stream in [0, 1), so a failure here reproduces. */
function rng(seed = 7): () => number {
  let a = seed;
  return () => {
    a = (a * 1103515245 + 12345) & 0x7fffffff;
    return a / 0x80000000;
  };
}

/** `count` generated values of `desc`. */
function generate(desc: GenDesc, count = 200): unknown[] {
  const next = rng();
  return Array.from({ length: count }, () => _stdlib.genValue(desc, next));
}

/** `type Tree = Leaf | Node(Int, Tree)` */
const TREE: GenDesc = {
  t: "Fix",
  name: "Tree",
  body: {
    t: "Union",
    variants: [
      { name: "Leaf", payloads: [] },
      { name: "Node", payloads: [{ t: "Int" }, { t: "Rec", name: "Tree" }] },
    ],
    base: [0],
  },
};

/** `type Chain = {v: Int, next: Option(Chain)}` */
const CHAIN: GenDesc = {
  t: "Fix",
  name: "Chain",
  body: {
    t: "Record",
    fields: [
      { name: "v", desc: { t: "Int" } },
      { name: "next", desc: { t: "Option", inner: { t: "Rec", name: "Chain" } } },
    ],
  },
};

/** `type Rose = {v: Int, kids: List(Rose)}` */
const ROSE: GenDesc = {
  t: "Fix",
  name: "Rose",
  body: {
    t: "Record",
    fields: [
      { name: "v", desc: { t: "Int" } },
      { name: "kids", desc: { t: "List", elem: { t: "Rec", name: "Rose" } } },
    ],
  },
};

/** `type Next = Done | More(Steps)` in `type Steps = {v: Int, next: Next}` */
const STEPS: GenDesc = {
  t: "Fix",
  name: "Steps",
  body: {
    t: "Record",
    fields: [
      { name: "v", desc: { t: "Int" } },
      {
        name: "next",
        desc: {
          t: "Union",
          variants: [
            { name: "Done", payloads: [] },
            { name: "More", payloads: [{ t: "Rec", name: "Steps" }] },
          ],
          base: [0],
        },
      },
    ],
  },
};

/** How many `Node`s deep a `Tree` goes, or `undefined` for a value that is not one. */
function treeDepth(v: unknown): number | undefined {
  const node = v as { _tag?: unknown; _0?: unknown; _1?: unknown } | null;
  if (node?._tag === "Leaf") return 0;
  if (node?._tag !== "Node" || typeof node._0 !== "number") return undefined;
  const rest = treeDepth(node._1);
  return rest === undefined ? undefined : rest + 1;
}

/** How many links a `Chain` has, or `undefined` for a value that is not one. */
function chainLength(v: unknown): number | undefined {
  const link = v as { v?: unknown; next?: { _tag?: unknown; _0?: unknown } } | null;
  if (typeof link?.v !== "number") return undefined;
  if (link.next?._tag === "None") return 1;
  if (link.next?._tag !== "Some") return undefined;
  const rest = chainLength(link.next._0);
  return rest === undefined ? undefined : rest + 1;
}

/** How many levels a `Rose` has, or `undefined` for a value that is not one. */
function roseHeight(v: unknown): number | undefined {
  const rose = v as { v?: unknown; kids?: unknown } | null;
  if (typeof rose?.v !== "number" || !Array.isArray(rose.kids)) return undefined;
  let tallest = 0;
  for (const kid of rose.kids) {
    const h = roseHeight(kid);
    if (h === undefined) return undefined;
    tallest = Math.max(tallest, h);
  }
  return tallest + 1;
}

describe("a generated value is a value of its for-all type", () => {
  it("builds a Tuple element by element, each honouring its own refinement", () => {
    // `Tuple(Text where nonempty, Int where negative)`
    const values = generate({
      t: "Tuple",
      items: [
        { t: "Text", minLen: 1 },
        { t: "Int", max: -1 },
      ],
    });
    for (const v of values) {
      expect(Array.isArray(v) && v.length === 2, JSON.stringify(v)).toBe(true);
      const [label, n] = v as [unknown, unknown];
      expect(typeof label === "string" && label.length > 0, JSON.stringify(v)).toBe(true);
      expect(typeof n === "number" && n < 0, JSON.stringify(v)).toBe(true);
    }
  });

  it("generates a Bytes as 0 to 50 bytes, any byte value among them", () => {
    const values = generate({ t: "Bytes" });
    for (const v of values) {
      expect(v instanceof Uint8Array, JSON.stringify(v)).toBe(true);
      expect((v as Uint8Array).length).toBeLessThanOrEqual(50);
    }
    const lengths = new Set(values.map((v) => (v as Uint8Array).length));
    expect(lengths.size).toBeGreaterThan(10);
    expect(lengths).toContain(0);
    expect(lengths).toContain(50);
    // A byte no ASCII text holds, so the values are not text's bytes.
    expect(values.some((v) => (v as Uint8Array).some((byte) => byte > 127))).toBe(true);
  });

  it("keys a Map by a Tuple the way the runtime keys one", () => {
    // An entry `insert` puts there is keyed by the pair's JSON; any other key no lookup could find.
    const values = generate({
      t: "Map",
      key: { t: "Tuple", items: [{ t: "Int" }, { t: "Int" }] },
      val: { t: "Text" },
    });
    const keys = values.flatMap((m) => Object.keys(m as Record<string, unknown>));
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) expect(k).toMatch(/^\[-?\d+,-?\d+\]$/);
  });

  it("keys a Map by a Bytes the way the runtime keys one", () => {
    // `insert` keys an entry by `entryKey` of its bytes; any other key no lookup could find.
    const values = generate({ t: "Map", key: { t: "Bytes" }, val: { t: "Int" } });
    const keys = values.flatMap((m) => Object.keys(m as Record<string, unknown>));
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      const bytes = Object.values(JSON.parse(k) as Record<string, unknown>);
      expect(
        bytes.every((b) => Number.isInteger(b) && Number(b) >= 0 && Number(b) <= 255),
        k,
      ).toBe(true);
      expect(_stdlib.entryKey(Uint8Array.from(bytes as number[]))).toBe(k);
    }
  });

  it("generates a recursive union to a bounded depth, every level a value of it", () => {
    const depths = generate(TREE).map(treeDepth);
    expect(depths).not.toContain(undefined);
    expect(Math.max(...(depths as number[]))).toBeGreaterThanOrEqual(2);
    expect(Math.max(...(depths as number[]))).toBeLessThanOrEqual(4);
  });

  it("ends a record that recurses through an Option at None", () => {
    const lengths = generate(CHAIN).map(chainLength);
    expect(lengths).not.toContain(undefined);
    expect(Math.max(...(lengths as number[]))).toBeGreaterThanOrEqual(2);
    expect(Math.max(...(lengths as number[]))).toBeLessThanOrEqual(5);
  });

  it("ends a record that recurses through a List at the empty list", () => {
    const heights = generate(ROSE, 50).map(roseHeight);
    expect(heights).not.toContain(undefined);
    expect(Math.max(...(heights as number[]))).toBeGreaterThanOrEqual(2);
    expect(Math.max(...(heights as number[]))).toBeLessThanOrEqual(5);
  });

  it("refuses a descriptor it has no generator for, rather than answering null", () => {
    expect(() => _stdlib.genValue({ t: "Opaque" } as unknown as GenDesc, rng())).toThrow(
      /no generator/,
    );
  });
});

describe("a shrunk counterexample is a value of its for-all type", () => {
  /** The counterexample a property that never holds is shrunk to. */
  function minimal(vars: Record<string, GenDesc>, shrink = true): unknown {
    const r = _stdlib.runPropertyTest({ name: "never", vars, trial: () => false, seed: 3, shrink });
    expect(r.pass).toBe(false);
    return JSON.parse((r.actual ?? "").replace(/^counterexample \(case \d+\/\d+\): /, ""));
  }

  it("shrinks a form to a shorter value of the shape it was generated in", () => {
    const { e } = minimal({ e: { t: "Text", form: "email" } }) as { e: string };
    expect(e).toMatch(/^[a-z]@[a-z]\.example\.com$/);
    const { u } = minimal({ u: { t: "Text", form: "url" } }) as { u: string };
    expect(u).toMatch(/^https:\/\/[a-z]\.example\.com\/[a-z]$/);
    const uuid: Record<string, GenDesc> = { id: { t: "Text", form: "uuid" } };
    expect(minimal(uuid)).toEqual(minimal(uuid, false));
  });

  it("shrinks a one-of value through the literals listed before it", () => {
    const vars: Record<string, GenDesc> = {
      size: { t: "OneOf", values: ["xs", "sm", "md", "lg"] },
    };
    const property = (shrink: boolean) =>
      _stdlib.runPropertyTest({
        name: "only-xs",
        vars,
        trial: (b) => b.size === "xs",
        shrink,
      });
    expect(property(false).actual).toMatch(/\{"size":"(md|lg)"\}$/);
    expect(property(true).actual).toMatch(/\{"size":"sm"\}$/);
  });

  it("shrinks a bounded Int toward zero without leaving its bounds", () => {
    expect(minimal({ n: { t: "Int", min: 1, max: 9 } })).toEqual({ n: 1 });
    expect(minimal({ n: { t: "Int", max: -1 } })).toEqual({ n: -1 });
    expect(minimal({ n: { t: "Int" } })).toEqual({ n: 0 });
  });

  it("shrinks a length-bounded Text to its shortest length, not to the empty one", () => {
    const { s } = minimal({ s: { t: "Text", minLen: 2 } }) as { s: string };
    expect(s).toHaveLength(2);
  });

  it("shrinks a failing Bytes to its shortest failing prefix, every candidate a Bytes", () => {
    const tried: unknown[] = [];
    let lastFailing: unknown;
    const r = _stdlib.runPropertyTest({
      name: "under-three",
      vars: { b: { t: "Bytes" } },
      trial: ({ b }) => {
        tried.push(b);
        const holds = (b as Uint8Array).length < 3;
        if (!holds) lastFailing = b;
        return holds;
      },
      seed: 3,
    });
    expect(r.pass).toBe(false);
    expect(tried.filter((b) => !(b instanceof Uint8Array))).toEqual([]);
    expect(lastFailing).toBeInstanceOf(Uint8Array);
    expect((lastFailing as Uint8Array).length).toBe(3);
    // The generated case is tried first without any of its bytes, then with its first half.
    const at = tried.findIndex((b) => (b as Uint8Array).length >= 3);
    const generated = tried[at] as Uint8Array;
    expect(tried.slice(at + 1, at + 3)).toEqual([
      generated.slice(0, 0),
      generated.slice(0, Math.floor(generated.length / 2)),
    ]);
  });

  it.each([
    ["one byte", 1, 45],
    ["36 bytes", 36, 3],
  ])("shrinks a Bytes of %s that fails at every length to the empty Bytes", (_, start, seed) => {
    const seen: unknown[] = [];
    const r = _stdlib.runPropertyTest({
      name: "never-bytes",
      vars: { b: { t: "Bytes" } },
      trial: ({ b }) => {
        seen.push(b);
        return false;
      },
      seed,
    });
    expect(r.pass).toBe(false);
    expect(seen[0]).toHaveLength(start);
    expect(seen.at(-1)).toEqual(new Uint8Array(0));
    expect(r.actual).toBe('counterexample (case 1/100): {"b":""}');
  });

  it("shrinks a Tuple element by element and keeps its arity", () => {
    const { p } = minimal({
      p: {
        t: "Tuple",
        items: [
          { t: "Text", minLen: 1 },
          { t: "Int", max: -1 },
        ],
      },
    }) as { p: unknown[] };
    expect(p).toHaveLength(2);
    expect((p[0] as string).length).toBe(1);
    expect(p[1]).toBe(-1);
  });

  it("shrinks a record field by field and keeps every field", () => {
    expect(
      minimal({
        r: {
          t: "Record",
          fields: [
            { name: "a", desc: { t: "Int", min: 5, max: 9 } },
            { name: "b", desc: { t: "Text" } },
          ],
        },
      }),
    ).toEqual({ r: { a: 5, b: "" } });
  });

  it.each<[string, GenDesc, unknown]>([
    [
      "a union variant's payloads",
      { t: "Union", variants: [{ name: "Box", payloads: [{ t: "Int", min: 3 }, { t: "Text" }] }] },
      { _tag: "Box", _0: 3, _1: "" },
    ],
    [
      "the payload of an Ok",
      { t: "Result", ok: { t: "Int", min: 3 }, err: { t: "Int", min: 3 } },
      { _0: 3 },
    ],
  ])("shrinks %s by their own types, keeping the variant", (_, desc, expected) => {
    const generated = minimal({ v: desc }, false) as { v: { _tag: string } };
    const shrunk = minimal({ v: desc }) as { v: { _tag: string } };
    expect(shrunk.v).toMatchObject(expected as object);
    expect(shrunk.v._tag).toBe(generated.v._tag);
  });
});

describe("a shrunk counterexample is as small as a failing value can be", () => {
  /** What failed `holds` first, what it is shrunk to, and how many trials that took. */
  function shrunkTo(desc: GenDesc, holds: (v: unknown) => boolean, count = 100) {
    let trials = 0;
    let last: unknown;
    let generated: unknown;
    const r = _stdlib.runPropertyTest({
      name: "smallest",
      vars: { v: desc },
      trial: ({ v }) => {
        trials++;
        const held = holds(v);
        if (!held) {
          generated ??= v;
          last = v;
        }
        return held;
      },
      count,
      seed: 3,
    });
    expect(r.pass).toBe(false);
    expect(r.actual).toContain(JSON.stringify({ v: last }));
    return { generated, value: last, trials: trials - (r.cases ?? 0) };
  }

  const some = (v: unknown) => ({ _tag: "Some", _0: v });
  const none = { _tag: "None" };
  const leaf = { _tag: "Leaf" };
  const node = (n: number, rest: unknown) => ({ _tag: "Node", _0: n, _1: rest });
  const INT: GenDesc = { t: "Int" };

  it.each<[string, GenDesc, (v: unknown) => boolean, unknown]>([
    [
      "a recursive union to one step from where it ends",
      TREE,
      (v) => treeDepth(v) === 0,
      node(0, leaf),
    ],
    [
      "a recursive union to as many steps as it takes to fail",
      TREE,
      (v) => (treeDepth(v) ?? 0) < 3,
      node(0, node(0, node(0, leaf))),
    ],
    [
      "a record that recurses through an Option",
      CHAIN,
      (v) => (chainLength(v) ?? 0) < 2,
      { v: 0, next: some({ v: 0, next: none }) },
    ],
    [
      "a record that recurses through a List",
      ROSE,
      (v) => (roseHeight(v) ?? 0) < 3,
      { v: 0, kids: [{ v: 0, kids: [{ v: 0, kids: [] }] }] },
    ],
    [
      "a List's elements, once it has lost what it can",
      { t: "List", elem: INT },
      (v) => (v as number[]).length < 3,
      [0, 0, 0],
    ],
    [
      "a Some's payload",
      { t: "Option", inner: INT },
      (v) => (v as { _tag: string })._tag === "None",
      some(0),
    ],
    [
      "a union that recurses, inside a record, to where it ends",
      STEPS,
      () => false,
      { v: 0, next: { _tag: "Done" } },
    ],
    [
      "a List of recursive values",
      { t: "List", elem: TREE },
      (v) => (v as unknown[]).every((t) => treeDepth(t) === 0),
      [node(0, leaf)],
    ],
  ])("shrinks %s", (_, desc, holds, smallest) => {
    const { generated, value } = shrunkTo(desc, holds);
    expect(generated).not.toEqual(smallest);
    expect(value).toEqual(smallest);
  });

  it("shrinks a Map's values and leaves the keys that are left as they were", () => {
    const desc: GenDesc = { t: "Map", key: { t: "Text", minLen: 3, maxLen: 3 }, val: INT };
    const { value } = shrunkTo(desc, (v) => Object.keys(v as object).length < 2);
    expect(Object.values(value as object)).toEqual([0, 0]);
    for (const k of Object.keys(value as object)) expect(k).toHaveLength(3);
  });

  it("takes only values of the type on the way", () => {
    const depths: (number | undefined)[] = [];
    shrunkTo(TREE, (v) => {
      depths.push(treeDepth(v));
      return (treeDepth(v) ?? 0) < 2;
    });
    expect(depths).not.toContain(undefined);
  });

  it("ends within a few trials for each part of the largest value generated", () => {
    /** `type Rose2 = {v: Int, a: List(Rose2), b: List(Rose2)}` */
    const kids: GenDesc = { t: "List", elem: { t: "Rec", name: "Rose2" } };
    const fields = [
      { name: "v", desc: INT },
      { name: "a", desc: kids },
      { name: "b", desc: kids },
    ];
    const desc: GenDesc = { t: "Fix", name: "Rose2", body: { t: "Record", fields } };
    const size = (v: unknown): number => {
      const r = v as { a: unknown[]; b: unknown[] };
      return 1 + [...r.a, ...r.b].reduce<number>((n, kid) => n + size(kid), 0);
    };
    const { value, trials } = shrunkTo(desc, (v) => size(v) < 250, 300);
    expect(size(value)).toBe(250);
    expect(trials).toBeLessThan(250 * 20);
  });
});

describe("a key named __proto__ is a key like any other", () => {
  /** `Text where one-of("__proto__")`, so every key a Map or Set of it holds is that one. */
  const PROTO_TEXT: GenDesc = { t: "OneOf", values: ["__proto__"] };
  const PROTO_OR_A: GenDesc = { t: "OneOf", values: ["__proto__", "a"] };
  const SMALL_INT: GenDesc = { t: "Int", min: 3, max: 9 };
  /** `{__proto__: <desc>, n: Int}` */
  const protoRecord = (desc: GenDesc): GenDesc => ({
    t: "Record",
    fields: [
      { name: "__proto__", desc },
      { name: "n", desc: SMALL_INT },
    ],
  });

  /**
   * The distinct lists of own keys among `desc`'s generated values that hold any, whether some value
   * holds any, and whether every value is a plain object.
   */
  function ownKeys(desc: GenDesc): { keys: string[]; someHeld: boolean; plain: boolean } {
    const values = generate(desc) as object[];
    const held = values.filter((v) => Object.keys(v).length > 0);
    return {
      keys: [...new Set(held.map((v) => Object.keys(v).join(",")))],
      someHeld: held.length > 0,
      plain: values.every((v) => Object.getPrototypeOf(v) === Object.prototype),
    };
  }

  // An object, unlike an Int, is one an assignment to "__proto__" would make the prototype.
  it.each<[string, GenDesc, string]>([
    ["a record field of an Int", protoRecord(SMALL_INT), "__proto__,n"],
    ["a record field of a record", protoRecord(protoRecord(SMALL_INT)), "__proto__,n"],
    ["a Set member", { t: "Set", elem: PROTO_TEXT }, "__proto__"],
    ["a Map key to an Int", { t: "Map", key: PROTO_TEXT, val: SMALL_INT }, "__proto__"],
    [
      "a Map key to a record",
      { t: "Map", key: PROTO_TEXT, val: protoRecord(SMALL_INT) },
      "__proto__",
    ],
  ])("generates %s as an own key", (_, desc, keys) => {
    expect(ownKeys(desc)).toEqual({ keys: [keys], someHeld: true, plain: true });
  });

  it.each<[string, GenDesc]>([
    ["an Int", SMALL_INT],
    ["a record", protoRecord(SMALL_INT)],
  ])("hands a trial a binder named __proto__ of %s as its own entry", (_, desc) => {
    const r = _stdlib.runPropertyTest({
      name: "proto-binder",
      vars: Object.fromEntries([["__proto__", desc]]),
      trial: (b) => Object.hasOwn(b, "__proto__") && Object.getPrototypeOf(b) === Object.prototype,
    });
    expect(r).toMatchObject({ pass: true, cases: 100 });
  });

  it.each<[string, Record<string, GenDesc>, string]>([
    ["a binder", Object.fromEntries([["__proto__", SMALL_INT]]), '{"__proto__":3}'],
    ["a record field", { r: protoRecord(SMALL_INT) }, '{"r":{"__proto__":3,"n":3}}'],
  ])("shrinks and reports %s named __proto__", (_, vars, counterexample) => {
    const r = _stdlib.runPropertyTest({ name: "never", vars, trial: () => false, seed: 3 });
    expect(r.actual).toBe(`counterexample (case 1/100): ${counterexample}`);
  });

  it.each<[string, GenDesc, string]>([
    ["Map", { t: "Map", key: PROTO_OR_A, val: { t: "Int", min: 3, max: 3 } }, '{"__proto__":3}'],
    ["Set", { t: "Set", elem: PROTO_OR_A }, '{"__proto__":true}'],
  ])("shrinks a %s to the __proto__ entry a trial fails on", (_, desc, entry) => {
    /** The `m` a trial failing while it holds "__proto__" reports, shrunk or as generated. */
    const reported = (shrink: boolean): string | undefined => {
      const r = _stdlib.runPropertyTest({
        name: "proto-entry",
        vars: { m: desc },
        trial: (b) => !Object.hasOwn(b.m as object, "__proto__"),
        seed: 1,
        shrink,
      });
      return r.actual?.slice(r.actual.indexOf("{"));
    };
    // The generated `m` holds "a" as well, or shrinking would have nothing to drop.
    expect(reported(false)).not.toBe(`{"m":${entry}}`);
    expect(reported(true)).toBe(`{"m":${entry}}`);
  });
});

describe("a trial whose run-reducer batch is rejected fails", () => {
  type StepApp = Parameters<typeof _stdlib.runReducerStep>[0];

  /** `slot <name> : Int where between(lo, hi)`, as codegen emits it, and one reducer. */
  function appWith(name: string, [lo, hi]: [number, number], reducer: ReducerSpec): StepApp {
    return {
      live: {},
      slots: {
        [name]: {
          value: lo,
          refine: (v) => typeof v === "number" && v >= lo && v <= hi,
          refineKind: "between",
          refineArgs: [lo, hi],
        },
      },
      reducers: [reducer],
    };
  }

  const inc: ReducerSpec = {
    name: "inc",
    event: { kind: "ui", ev: "click" },
    apply: (live) => ({ slots: { count: (live.count as number) + 1 }, emits: [] }),
  };

  /** `invariant = run-reducer(inc).slots.count >= 0`, which holds whenever `inc` runs. */
  function property(vars: Record<string, GenDesc>) {
    const app = appWith("count", [0, 3], inc);
    return _stdlib.runPropertyTest({
      name: "inc-keeps-count-in-range",
      vars,
      trial: (b) => {
        const after = _stdlib.runReducerStep(app, { slots: { count: b.n } }, "inc", {});
        return (after.slots.count as number) >= 0;
      },
    });
  }

  it("fails the property, naming the reducer and the rejection", () => {
    const r = property({ n: { t: "Int", min: 0, max: 3 } });
    expect(r.pass).toBe(false);
    expect(r.actual).toMatch(/^counterexample \(case \d+\/100\): \{"n":3\}/);
    expect(r.actual).toContain(
      'reducer "inc" was rejected: slot "count" cannot hold 4 (between(0, 3))',
    );
  });

  it("leaves a property whose reducer commits on every trial passing", () => {
    const r = property({ n: { t: "Int", min: 0, max: 2 } });
    expect(r).toMatchObject({ pass: true, cases: 100 });
  });

  it("shrinks within the for-all type, so a rejection it reports is one a trial met", () => {
    // Shrinking `n` toward 0 would hand `keep` a value the slot refuses, and the report would blame that.
    const app = appWith("level", [1, 3], {
      name: "keep",
      event: { kind: "ui", ev: "click" },
      apply: (live) => ({ slots: { level: live.level }, emits: [] }),
    });
    const r = _stdlib.runPropertyTest({
      name: "stays-below-two",
      vars: { n: { t: "Int", min: 1, max: 3 } },
      trial: (b) => {
        const after = _stdlib.runReducerStep(app, { slots: { level: b.n } }, "keep", {});
        return (after.slots.level as number) < 2;
      },
    });
    expect(r.pass).toBe(false);
    expect(r.actual).toMatch(/^counterexample \(case \d+\/100\): \{"n":2\}$/);
  });

  // Refused exactly when `step` is more than `count`.
  const take: ReducerSpec = {
    name: "take",
    event: { kind: "ui", ev: "click" },
    apply: (live) => ({
      slots: { count: (live.count as number) - (live.step as number) },
      emits: [],
    }),
  };
  const takeApp = (): StepApp => {
    const app = appWith("count", [0, 100], take);
    app.slots.step = { value: 1 };
    return app;
  };
  /** What `count` is after `take` runs on `count` and `step`; throws when it is refused. */
  const after = (app: StepApp, count: unknown, step: unknown): number =>
    _stdlib.runReducerStep(app, { slots: { count, step } }, "take", {}).slots.count as number;

  it("shrinks an invariant failure only through trials in which every step ran", () => {
    // n in 1..11 commits 0..10 and fails; n = 0 is refused, a failure of another kind.
    const app = takeApp();
    const r = _stdlib.runPropertyTest({
      name: "take-stays-above-ten",
      vars: { n: { t: "Int", min: 0, max: 100 } },
      trial: (b) => after(app, b.n, 1) > 10,
    });
    expect(r.actual).toMatch(/^counterexample \(case \d+\/100\): \{"n":1\}$/);
  });

  it("shrinks a refused trial only among trials refused the same way", () => {
    // The step-1 trial fails too, but with every step run: not the failure the refused case reports.
    const app = takeApp();
    const property = (shrink: boolean) =>
      _stdlib.runPropertyTest({
        name: "take-from-ten-lands-on-seven",
        vars: { s: { t: "Int", min: 1, max: 50 } },
        trial: (b) => after(app, 10, b.s) === 7,
        shrink,
      });
    const generated = /\{"s":(\d+)\}/.exec(property(false).actual ?? "")?.[1];
    const m = /^counterexample \(case \d+\/100\): \{"s":(\d+)\} — (.*)$/.exec(
      property(true).actual ?? "",
    );
    const s = Number(m?.[1]);
    expect(s).toBeGreaterThan(10);
    expect(s).toBeLessThan(Number(generated));
    expect(m?.[2]).toBe(
      `reducer "take" was rejected: slot "count" cannot hold ${10 - s} (between(0, 100))`,
    );
  });

  // Fixed rather than taken from a name, so renaming a test keeps its case. Each test asserts the
  // generated case it needs before it shrinks one.
  const SEED = 4;

  /** Each of `names` as `slot <name> : Int where between(0, 100)`, beside a plain slot `s`. */
  function percentApp(names: readonly string[], reducers: ReducerSpec[]): StepApp {
    const between = (v: unknown) => typeof v === "number" && v >= 0 && v <= 100;
    const slot = { value: 0, refine: between, refineKind: "between", refineArgs: [0, 100] };
    return {
      live: {},
      slots: { ...Object.fromEntries(names.map((n) => [n, slot])), s: { value: 0 } },
      reducers,
    };
  }

  /** A reducer that writes what `write` makes of the slot `s`. */
  const writing = (name: string, write: (s: number) => Record<string, number>): ReducerSpec => ({
    name,
    event: { kind: "ui", ev: "click" },
    apply: (live) => ({ slots: write(live.s as number), emits: [] }),
  });

  /**
   * A property over `s` from 1 to `max` that runs `reducers` in turn and holds whenever they all
   * commit, so a trial fails only by being refused. Answers the counterexample's `s` and reason.
   */
  function refused(
    app: StepApp,
    reducers: readonly string[],
    max: number,
    opts: { seed: number; shrink: boolean },
  ): { s: number; reason: string | undefined } {
    const r = _stdlib.runPropertyTest({
      name: "refused",
      vars: { s: { t: "Int", min: 1, max } },
      trial: (b) => {
        let state = { slots: { s: b.s } as Record<string, unknown> };
        for (const name of reducers) state = _stdlib.runReducerStep(app, state, name, {});
        return true;
      },
      ...opts,
    });
    const m = /^counterexample \(case \d+\/100\): \{"s":(\d+)\} — (.*)$/.exec(r.actual ?? "");
    return { s: Number(m?.[1]), reason: m?.[2] };
  }

  it("does not shrink a refused trial toward one refused for another slot", () => {
    // `low` refuses s above 10 and `high` s below 20, so every trial is refused by one or both.
    const app = percentApp(
      ["low", "high"],
      [writing("split", (s) => ({ low: 10 - s, high: s - 20 }))],
    );
    const run = (shrink: boolean) => refused(app, ["split"], 50, { seed: SEED, shrink });
    const generated = run(false).s;
    expect(generated).toBeGreaterThanOrEqual(20);
    const { s, reason } = run(true);
    expect(s).toBeGreaterThanOrEqual(20);
    expect(s).toBeLessThanOrEqual(generated);
    expect(reason).toBe(
      `reducer "split" was rejected: slot "low" cannot hold ${10 - s} (between(0, 100))`,
    );
  });

  it("keeps every slot that refused the generated case in the case it shrinks to", () => {
    // `wide` refuses every s and `narrow` s above 30, so below 31 `wide` refuses alone.
    const app = percentApp(
      ["wide", "narrow"],
      [writing("split", (s) => ({ wide: s - 100, narrow: 30 - s }))],
    );
    const run = (shrink: boolean) => refused(app, ["split"], 50, { seed: SEED, shrink });
    expect(run(false).s).toBeGreaterThan(30);
    const { s, reason } = run(true);
    expect(s).toBeGreaterThan(30);
    expect(reason).toBe(
      `reducer "split" was rejected: slot "wide" cannot hold ${s - 100} (between(0, 100)), slot "narrow" cannot hold ${30 - s} (between(0, 100))`,
    );
  });

  it("does not shrink a refused trial toward one another reducer refused", () => {
    // `a` then `b` write `count`: `a` refuses s = 1 and `b` every s from 2, for the same slot.
    const app = percentApp(
      ["count"],
      [writing("a", (s) => ({ count: s - 2 })), writing("b", (s) => ({ count: s - 25 }))],
    );
    const run = (shrink: boolean) => refused(app, ["a", "b"], 24, { seed: SEED, shrink });
    expect(run(false).s).toBeGreaterThan(1);
    const { s, reason } = run(true);
    expect(s).toBeGreaterThan(1);
    expect(reason).toBe(
      `reducer "b" was rejected: slot "count" cannot hold ${s - 25} (between(0, 100))`,
    );
  });
});

describe("a trial that throws fails with what it threw", () => {
  const thrown = (e: unknown) =>
    _stdlib.runPropertyTest({
      name: "throws",
      vars: { n: { t: "Int", min: 0, max: 0 } },
      trial: () => {
        throw e;
      },
    }).actual;

  it.each([
    ["a panic, as a panic", new KumikiPanic("Key 1 is not in {}"), "panicked: Key 1 is not in {}"],
    [
      "any other error, as a throw",
      new TypeError("x.map is not a function"),
      "threw: x.map is not a function",
    ],
    ["a value that is not an error", "boom", "threw: boom"],
  ])("%s", (_, e, reason) => {
    expect(thrown(e)).toBe(`counterexample (case 1/100): {"n":0} — ${reason}`);
  });

  const panic = (n: number) => new KumikiPanic(`Index ${n} is out of range`);
  const error = (n: number) => new Error(`Index ${n} is out of range`);

  it.each([
    ["a panic", "is false", "panicked", panic, undefined],
    ["a panic", "throws", "panicked", panic, error],
    ["a throw", "is false", "threw", error, undefined],
    ["a throw", "panics", "threw", error, panic],
  ])("shrinks %s, never to a trial that %s", (_fails, _other, kind, from10, under10) => {
    // n = 0 holds, n from 1 to 9 fails the other way, and from 10 the trial throws `from10`.
    const property = (shrink: boolean) =>
      _stdlib.runPropertyTest({
        name: "fails-from-ten",
        vars: { n: { t: "Int", min: 0, max: 100 } },
        trial: (b) => {
          const n = b.n as number;
          if (n >= 10) throw from10(n);
          if (n > 0 && under10) throw under10(n);
          return n === 0;
        },
        shrink,
      });
    const reported = (shrink: boolean) =>
      /^counterexample \(case \d+\/100\): \{"n":(\d+)\} — (.*)$/.exec(
        property(shrink).actual ?? "",
      );
    const generated = Number(reported(false)?.[1]);
    expect(generated).toBeGreaterThanOrEqual(10);
    const m = reported(true);
    const n = Number(m?.[1]);
    expect(n).toBeGreaterThanOrEqual(10);
    expect(n).toBeLessThanOrEqual(generated);
    expect(m?.[2]).toBe(`${kind}: Index ${n} is out of range`);
  });

  it("stops at the value next to the simplest one, where halving the distance rounds back to it", () => {
    // Floats are 2 apart here, so there is none between these two.
    const [simplest, next] = [9007199254740994, 9007199254740996];
    const r = _stdlib.runPropertyTest({
      name: "far-out",
      vars: { n: { t: "Float", min: simplest, max: 9007199254750000 } },
      trial: (b) => b.n === simplest,
    });
    expect(r.actual).toMatch(new RegExp(`: \\{"n":${next}\\}$`));
  });

  it("leaves an invariant that is false without a reason", () => {
    const r = _stdlib.runPropertyTest({
      name: "false",
      vars: { n: { t: "Int", min: 0, max: 0 } },
      trial: () => false,
    });
    expect(r.actual).toBe('counterexample (case 1/100): {"n":0}');
  });
});

describe("a value of a type that recurses through two collections at once", () => {
  /** `type Rose2 = {v: Int, a: List(Rose2), b: List(Rose2)}` */
  const ROSE2: GenDesc = {
    t: "Fix",
    name: "Rose2",
    body: {
      t: "Record",
      fields: [
        { name: "v", desc: { t: "Int" } },
        { name: "a", desc: { t: "List", elem: { t: "Rec", name: "Rose2" } } },
        { name: "b", desc: { t: "List", elem: { t: "Rec", name: "Rose2" } } },
      ],
    },
  };

  /** How many records a `Rose2` holds, itself included. */
  const size = (v: unknown): number => {
    const r = v as { a: unknown[]; b: unknown[] };
    return 1 + [...r.a, ...r.b].reduce<number>((n, kid) => n + size(kid), 0);
  };

  it("stays small, each step into it generating fewer members", () => {
    // Ten members a list at every level would allow (1 + 20 + 20² + 20³ + 20⁴) records.
    const sizes = generate(ROSE2, 50).map(size);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(
      1 + 20 + 20 * 10 + 20 * 10 * 4 + 20 * 10 * 4 * 2,
    );
    expect(Math.max(...sizes)).toBeGreaterThan(20);
  });
});
