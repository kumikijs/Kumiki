import { _stdlib, KumikiPanic, type ReducerSpec, type TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { thrownBy } from "./helpers/thrown.ts";

type ReducerTestInput = Parameters<typeof _stdlib.runReducerTest>[0];
type Emit = { effect: string; args: unknown[] };

const reducerTest = (over: Partial<ReducerTestInput>) =>
  _stdlib.runReducerTest({
    name: "t",
    target: "r",
    slotMetas: {},
    givenSlots: {},
    result: { slots: {}, emits: [] },
    panic: null,
    expect: { kind: "state", slots: {}, effects: [] },
    ...over,
  });

const produced = (slots: Record<string, unknown>, emits: Emit[] = []) => ({ slots, emits });

const expected = (
  slots: Record<string, unknown>,
  effects: { effect: string; args: unknown[]; argsSpecified: boolean }[] = [],
): ReducerTestInput["expect"] => ({ kind: "state", slots, effects });

const persistOf = (arg: unknown) => ({ effect: "persist", args: [arg], argsSpecified: true });

describe("runReducerTest", () => {
  it.each<[string, Partial<ReducerTestInput>]>([
    [
      "slots and effects match",
      { givenSlots: { count: 0 }, result: produced({ count: 1 }), expect: expected({ count: 1 }) },
    ],
    [
      "an expected panic matches by substring",
      {
        result: null,
        panic: "draft cannot be empty",
        expect: { kind: "panic", message: "cannot be empty" },
      },
    ],
    [
      "a bare effect name matches by name only",
      {
        result: produced({}, [{ effect: "persist", args: [{ x: 1 }] }]),
        expect: expected({}, [{ effect: "persist", args: [], argsSpecified: false }]),
      },
    ],
    [
      "<any-id> matches any value at a slot position",
      {
        result: produced({ id: "9ab3-generated-uuid" }),
        expect: expected({ id: _stdlib.wild("any-id") }),
      },
    ],
    [
      "<slots.X> in an effect arg matches the post-execution slot value",
      {
        result: produced({ todos: { a: { text: "Hi" } } }, [
          { effect: "persist", args: [{ a: { text: "Hi" } }] },
        ]),
        expect: expected({ todos: { a: { text: "Hi" } } }, [
          persistOf(_stdlib.wild("slot", "todos")),
        ]),
      },
    ],
    [
      "an <any-id> map key matches exactly one generated entry, comparing its value shape",
      {
        result: produced({
          todos: { "uuid-xyz": { id: "uuid-xyz", text: "Hello", done: false, createdAt: 1717 } },
          draft: "",
        }),
        expect: expected({
          todos: {
            [_stdlib.WILD_ENTRIES]: [
              {
                id: _stdlib.wild("any-id"),
                text: "Hello",
                done: false,
                createdAt: _stdlib.wild("any-id"),
              },
            ],
          },
          draft: "",
        }),
      },
    ],
  ])("passes when %s", (_, input) => {
    expect(reducerTest(input).pass).toBe(true);
  });

  const any = _stdlib.wild("any-id");
  it.each<[string, unknown[], unknown[], boolean]>([
    ["two values in the order the entries hold them", ["a", "b"], ["a", "b"], true],
    ["two values in the other order", ["b", "a"], ["a", "b"], true],
    ["one value twice, for two entries that hold it", ["a", "a"], ["a", "a"], true],
    ["one value twice, for two entries of which one holds it", ["a", "a"], ["a", "b"], false],
    ["a value no entry holds beside one that an entry does", ["zzz", "a"], ["a", "b"], false],
    ["two values for one entry", ["zzz", "a"], ["a"], false],
    ["two values for three entries", ["a", "b"], ["a", "b", "c"], false],
    ["an <any-id> before the value its entry would take", [any, "a"], ["a", "b"], true],
    ["an <any-id> after that value", ["a", any], ["a", "b"], true],
    [
      "wider patterns that have to give way twice",
      [
        { x: any, y: any },
        { x: 1, y: any },
        { x: 1, y: 1 },
      ],
      [
        { x: 1, y: 1 },
        { x: 1, y: 2 },
        { x: 2, y: 2 },
      ],
      true,
    ],
  ])("pairs %s: %j with %j", (_, wanted, held, pass) => {
    const entries = Object.fromEntries(held.map((v, i) => [`id${i}`, v]));
    const input = {
      result: produced({ items: entries }),
      expect: expected({ items: { [_stdlib.WILD_ENTRIES]: wanted } }),
    };
    expect(reducerTest(input).pass).toBe(pass);
  });

  it.each<[string, Partial<ReducerTestInput>, string | RegExp]>([
    [
      "it emits an effect the test does not expect",
      { result: produced({}, [{ effect: "persist", args: [] }]) },
      /^effects\.length$/,
    ],
    [
      "a parenthesised effect pins its args, so persist() rejects persist(x)",
      {
        result: produced({}, [{ effect: "persist", args: [1] }]),
        expect: expected({}, [{ effect: "persist", args: [], argsSpecified: true }]),
      },
      "args",
    ],
    [
      "objects differ in keys whose values are undefined",
      { result: produced({ s: { a: undefined } }), expect: expected({ s: { b: undefined } }) },
      /^slots\.s/,
    ],
    [
      "a <slots.X> effect arg does not equal the slot value",
      {
        result: produced({ todos: { a: 1 } }, [{ effect: "persist", args: [{ a: 2 }] }]),
        expect: expected({ todos: { a: 1 } }, [persistOf(_stdlib.wild("slot", "todos"))]),
      },
      "args",
    ],
    [
      "an <any-id> map key matches no entry",
      {
        result: produced({ todos: {} }),
        expect: expected({ todos: { [_stdlib.WILD_ENTRIES]: [{ text: "Hello" }] } }),
      },
      /^slots\.todos$/,
    ],
    [
      "an <any-id> map key matches more than one entry",
      {
        result: produced({ todos: { a: { text: "Hello" }, b: { text: "Hello" } } }),
        expect: expected({ todos: { [_stdlib.WILD_ENTRIES]: [{ text: "Hello" }] } }),
      },
      /^slots\.todos$/,
    ],
  ])("fails when %s", (_, input, diffAt) => {
    const r = reducerTest(input);
    expect(r.pass).toBe(false);
    expect(r.diffAt).toMatch(diffAt);
  });

  it("reports the diff path and both leaf values on a slot mismatch", () => {
    const r = reducerTest({
      givenSlots: { msg: "Helo" },
      result: produced({ msg: "Helo" }),
      expect: expected({ msg: "Hello" }),
    });
    expect(r.pass).toBe(false);
    expect(r.diffAt).toBe("slots.msg");
    expect(r.leaf).toEqual({ expected: "Hello", actual: "Helo" });
  });

  it("writes the whole expectation as it was written, with no marker of its own", () => {
    const r = reducerTest({
      result: produced({ items: { x: "a" }, pick: "z" }),
      expect: expected({
        items: { [_stdlib.WILD_ENTRIES]: ["zzz", "a"] },
        pick: _stdlib.wild("any-id"),
      }),
    });
    expect(r.expected).toBe(
      'slots={"items":{"<any-id> 1":"zzz","<any-id> 2":"a"},"pick":"<any-id>"} effects=[]',
    );
  });

  it.each<[string, unknown[], unknown[]]>([
    ["value", [1], [2]],
    ["count", [null], []],
  ])("reports both argument lists when an effect's args differ in %s", (_, args, emitted) => {
    const r = reducerTest({
      result: produced({}, [{ effect: "persist", args: emitted }]),
      expect: expected({}, [{ effect: "persist", args, argsSpecified: true }]),
    });
    expect(r.pass).toBe(false);
    expect(r.diffAt).toBe("effects[0].args");
    expect(r.leaf).toEqual({ expected: args, actual: emitted });
  });

  it.each<[string, Record<string, unknown>, unknown[], unknown[], unknown[]]>([
    [
      "a <slots.X> argument as that slot's final value",
      { todos: { a: 1 } },
      [_stdlib.wild("slot", "todos")],
      [{ a: 2 }],
      [{ a: 1 }],
    ],
    [
      "an <any-id> field as <any-id>",
      {},
      [{ id: _stdlib.wild("any-id"), text: "a" }],
      [{ id: "u1", text: "b" }],
      [{ id: "<any-id>", text: "a" }],
    ],
    [
      "a Map's <any-id> key as <any-id>",
      {},
      [{ [_stdlib.WILD_ENTRIES]: [1] }],
      [{ x: 2 }],
      [{ "<any-id>": 1 }],
    ],
    [
      "a Map's two <any-id> keys as numbered <any-id>s, each with its value",
      {},
      [{ a: 0, [_stdlib.WILD_ENTRIES]: [1, _stdlib.wild("any-id")] }],
      [{ a: 0 }],
      [{ a: 0, "<any-id> 1": 1, "<any-id> 2": "<any-id>" }],
    ],
    [
      "a Set's <any-id> member as <any-id>",
      {},
      [{ a: true, [_stdlib.WILD_MEMBERS]: 1 }],
      [{ a: true }],
      [{ a: true, "<any-id>": true }],
    ],
    [
      "a Set's two <any-id> members as numbered <any-id>s",
      {},
      [{ [_stdlib.WILD_MEMBERS]: 2 }],
      [{ a: true }],
      [{ "<any-id> 1": true, "<any-id> 2": true }],
    ],
    [
      "a Set's <slots.X> member as that slot's final value",
      { k: "b" },
      [{ [_stdlib.WILD_SLOT_KEYS]: [[_stdlib.wild("slot", "k"), true]] }],
      [{ c: true }],
      [{ b: true }],
    ],
    [
      "<slots.X> keys that are already one of the others by the names of their slots",
      { k: "b", l: "b" },
      [
        {
          b: 1,
          [_stdlib.WILD_SLOT_KEYS]: ["k", "l", "l"].map((name, i) => [
            _stdlib.wild("slot", name),
            i,
          ]),
        },
      ],
      [{ b: 1 }],
      [{ b: 1, "b (<slots.k>)": 0, "b (<slots.l>)": 1, "b (<slots.l> 2)": 2 }],
    ],
  ])("shows %s in an effect's expected args", (_, slots, args, emitted, shown) => {
    const r = reducerTest({
      result: produced(slots, [{ effect: "persist", args: emitted }]),
      expect: expected({}, [{ effect: "persist", args, argsSpecified: true }]),
    });
    expect(r.diffAt).toBe("effects[0].args");
    expect(r.leaf).toEqual({ expected: shown, actual: emitted });
  });

  it("shows a <slots.X> slot expectation as that slot's final value", () => {
    const r = reducerTest({
      result: produced({ n: 1, xs: [2] }),
      expect: expected({ n: _stdlib.wild("slot", "xs") }),
    });
    expect(r.diffAt).toBe("slots.n");
    expect(r.leaf).toEqual({ expected: [2], actual: 1 });
  });

  it("reports a reducer that panicked where state was expected as an unexpected panic", () => {
    expect(reducerTest({ result: null, panic: "boom", expect: expected({ n: 1 }) })).toEqual({
      name: "t",
      pass: false,
      expected: '{"n":1}',
      actual: 'panic: "boom"',
      diffAt: "(unexpected panic)",
    });
  });
});

describe("runTileTest", () => {
  const tileTest = (over: Partial<Parameters<typeof _stdlib.runTileTest>[0]>) =>
    _stdlib.runTileTest({ name: "t", actual: null, panic: null, expected: null, ...over });

  it("compares structure, ignoring handlers", () => {
    const actual = {
      kind: "column",
      children: [{ kind: "button", text: "+1", props: { onClick: () => undefined } }],
    };
    const expectedTree = {
      kind: "column",
      children: [{ kind: "button", text: "+1", props: {} }],
    };
    expect(tileTest({ actual, expected: expectedTree }).pass).toBe(true);
  });

  it("exposes the leaf text values on a `.text` mismatch", () => {
    const r = tileTest({
      actual: { kind: "heading", text: "Cont: 5" },
      expected: { kind: "heading", text: "Count: 5" },
    });
    expect(r.pass).toBe(false);
    expect(r.diffAt).toContain("text");
    expect(r.leaf).toEqual({ expected: "Count: 5", actual: "Cont: 5" });
  });

  it("names a root kind mismatch without a leading dot, and leaves `leaf` unset", () => {
    const r = tileTest({ actual: { kind: "row" }, expected: { kind: "column" } });
    expect(r.pass).toBe(false);
    expect(r.diffAt?.startsWith(".")).toBe(false);
    expect(r.diffAt).toContain("kind");
    expect(r.leaf).toBeUndefined();
  });

  it("reports a tile that panicked as it rendered as an unexpected panic", () => {
    const r = tileTest({
      panic: "Index 0 is out of range for a List of length 0",
      expected: { kind: "heading", text: "First: 1" },
    });
    expect(r).toEqual({
      name: "t",
      pass: false,
      expected: 'heading("First: 1")',
      actual: 'panic: "Index 0 is out of range for a List of length 0"',
      diffAt: "(unexpected panic)",
    });
  });

  it("reports an unexpected panic as a reducer-test does", () => {
    const tile = tileTest({ panic: "boom", expected: { kind: "text", text: "x" } });
    const reducer = reducerTest({ result: null, panic: "boom", expect: expected({ n: 1 }) });
    const shape = (r: TestResult) => ({ pass: r.pass, actual: r.actual, diffAt: r.diffAt });
    expect(shape(tile)).toEqual(shape(reducer));
  });
});

describe("resetLive", () => {
  it("clears, seeds defaults, then applies given", () => {
    const live: Record<string, unknown> = { stale: 1 };
    _stdlib.resetLive(live, { count: { value: 0 }, name: { value: "x" } }, { count: 5 });
    expect(live).toEqual({ count: 5, name: "x", route: expect.anything() });
    expect(live.route).toMatchObject({ path: "/", pattern: "/" });
  });

  type Seed = (live: Record<string, unknown>) => Record<string, unknown>;
  it.each<[string, Seed, Record<string, unknown>]>([
    ["a slot's declared value", (live) => ({ count: (live.count as number) + 1 }), { count: 1 }],
    ["the empty route", (live) => ({ name: (live.route as { path: string }).path }), { name: "/" }],
  ])("evaluates a seed given as a function after the reset, so it reads %s", (_, seed, want) => {
    const live: Record<string, unknown> = { count: 9 };
    _stdlib.resetLive(live, { count: { value: 0 }, name: { value: "x" } }, () => seed(live));
    expect(live).toMatchObject(want);
  });
});

describe("runReducerTestFlow (a mocked stream)", () => {
  type FlowInput = Parameters<typeof _stdlib.runReducerTestFlow>[0];

  /** An app whose reducers note what each result of the stream `feed` hands them, and if it runs. */
  const feedApp = (): FlowInput["app"] => {
    const app: FlowInput["app"] = {
      slots: { seen: { value: [] } },
      live: {},
      effects: { feed: { cap: "http.get", stream: true } },
      caps: [],
      http: undefined,
      reducers: [
        {
          name: "start",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: {}, emits: [{ effect: "feed", args: ["in"] }] }),
        },
        ...(["item", "ok", "err"] as const).map((outcome) => ({
          name: outcome,
          event: { kind: "effect" as const, effect: "feed", outcome },
          apply: (live: Record<string, unknown>, p: Record<string, unknown>) => {
            const note = [outcome, p.$1, p.$2, app._running?.("feed", []) === true];
            return { slots: { seen: [...(live.seen as unknown[]), note] }, emits: [] };
          },
        })),
      ],
    };
    return app;
  };

  it.each<[string, FlowInput["mocks"][string], unknown[][]]>([
    ["nothing at once", { items: [] }, []],
    [
      "the items of one left open",
      { items: ["a", "b"] },
      [
        ["item", "a", "in", true],
        ["item", "b", "in", true],
      ],
    ],
    [
      "an item and the end",
      { items: ["a"], end: { outcome: "ok", value: null } },
      [
        ["item", "a", "in", true],
        ["ok", null, "in", false],
      ],
    ],
    [
      "an item and the failure",
      { items: ["a"], end: { outcome: "err", value: "lost" } },
      [
        ["item", "a", "in", true],
        ["err", "lost", "in", false],
      ],
    ],
    ["a failure alone", { outcome: "err", value: "no" }, [["err", "no", "in", false]]],
  ])("hands over %s", (_, feed, seen) => {
    const app = feedApp();
    _stdlib.resetLive(app.live, app.slots, {});
    const result = _stdlib.runReducerTestFlow({
      name: "t",
      app,
      target: "start",
      el: {},
      mocks: { feed },
      expect: { kind: "state", slots: { seen }, effects: [] },
    });
    expect(result).toMatchObject({ pass: true });
  });
});

describe("runReducerTestFlow (reducer-test effect mocks)", () => {
  type FlowInput = Parameters<typeof _stdlib.runReducerTestFlow>[0];
  type FlowApp = FlowInput["app"];
  // `fetchUser` emits `loadUser`; its result drives `userLoaded` (.ok) or `userFailed` (.err), and
  // a failure with a 401 then `signedOut`, which `app.http` names for it.
  const makeFlowApp = (): FlowApp => ({
    slots: { users: { value: {} }, error: { value: "" } },
    live: {},
    effects: { loadUser: { cap: "http.get", httpError: true } },
    caps: [],
    http: { on401: "signedOut" },
    reducers: [
      {
        name: "fetchUser",
        event: { kind: "ui", ev: "click" },
        apply: (_live, p) => ({
          slots: {},
          emits: [{ effect: "loadUser", args: [(p as { $el: unknown }).$el] }],
        }),
      },
      {
        name: "userLoaded",
        event: { kind: "effect", effect: "loadUser", outcome: "ok" },
        apply: (live, p) => {
          const u = (p as { $1: { id: string } }).$1;
          return { slots: { users: { ...(live.users as object), [u.id]: u } }, emits: [] };
        },
      },
      {
        name: "userFailed",
        event: { kind: "effect", effect: "loadUser", outcome: "err" },
        apply: (_live, p) => ({ slots: { error: (p as { $1: unknown }).$1 }, emits: [] }),
      },
      {
        name: "signedOut",
        event: { kind: "lifecycle", name: "app.http-401" },
        apply: () => ({ slots: { users: {} }, emits: [] }),
      },
    ],
  });

  const run = (app: FlowApp, rest: Pick<FlowInput, "mocks" | "expect">) => {
    _stdlib.resetLive(app.live, app.slots, { users: {}, error: "" });
    return _stdlib.runReducerTestFlow({
      name: "t",
      app,
      target: "fetchUser",
      el: { id: "u1" },
      ...rest,
    });
  };

  it.each<[string, Pick<FlowInput, "mocks" | "expect">]>([
    [
      "delivers a mocked `ok` result to the .ok reducer",
      {
        mocks: { loadUser: { outcome: "ok", value: { id: "u1", name: "Alice" } } },
        expect: expected({ users: { u1: { id: "u1", name: "Alice" } }, error: "" }),
      },
    ],
    [
      "delivers a mocked `err` result to the .err reducer",
      {
        mocks: { loadUser: { outcome: "err", value: "boom" } },
        expect: expected({ users: {}, error: "boom" }),
      },
    ],
    [
      "resolves `delay(ms, ok(v))` immediately, in virtual time",
      {
        mocks: { loadUser: { outcome: "ok", value: { id: "u1", name: "Z" }, delayMs: 500 } },
        expect: expected({ users: { u1: { id: "u1", name: "Z" } }, error: "" }),
      },
    ],
    [
      "leaves a non-mocked emit residual, asserted via expect.effects",
      {
        mocks: {},
        expect: expected({ users: {}, error: "" }, [
          { effect: "loadUser", args: [], argsSpecified: false },
        ]),
      },
    ],
  ])("%s", (_, rest) => {
    expect(run(makeFlowApp(), rest).pass).toBe(true);
  });

  // `ask` emits `first(x)` for each `x` it is given; each of `first`'s reducers records its `$2`
  // and emits `second` with that `$2` upper-cased, whose reducers record theirs.
  const keyedApp = (asks: string[]): FlowApp => {
    const recorder = (effect: string, outcome: "ok" | "err", next?: string) => ({
      name: `${effect}-${outcome}`,
      event: { kind: "effect" as const, effect, outcome },
      apply: (live: Record<string, unknown>, p: Record<string, unknown>) => ({
        slots: { keys: [...(live.keys as string[]), `${effect}.${outcome}:${String(p.$2)}`] },
        emits: next ? [{ effect: next, args: [String(p.$2).toUpperCase()] }] : [],
      }),
    });
    return {
      slots: { keys: { value: [] } },
      live: {},
      effects: {},
      caps: [],
      http: undefined,
      reducers: [
        {
          name: "ask",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: {}, emits: asks.map((x) => ({ effect: "first", args: [x] })) }),
        },
        recorder("first", "ok", "second"),
        recorder("first", "err", "second"),
        recorder("second", "ok"),
        recorder("second", "err"),
      ],
    };
  };

  it.each<["ok" | "err", "ok" | "err", string[], string[]]>([
    ["ok", "ok", ["a"], ["first.ok:a", "second.ok:A"]],
    ["err", "err", ["a"], ["first.err:a", "second.err:A"]],
    ["ok", "err", ["a"], ["first.ok:a", "second.err:A"]],
    ["ok", "ok", ["a", "c"], ["first.ok:a", "first.ok:c", "second.ok:A", "second.ok:C"]],
  ])("passes each emit's own input as the second bind (%s, then %s, first emitted for %j)", (first, second, asks, keys) => {
    const app = keyedApp(asks);
    _stdlib.resetLive(app.live, app.slots, { keys: [] });
    const r = _stdlib.runReducerTestFlow({
      name: "t",
      app,
      target: "ask",
      el: {},
      mocks: { first: { outcome: first, value: "v" }, second: { outcome: second, value: "w" } },
      expect: expected({ keys }),
    });
    expect(app.live.keys).toEqual(keys);
    expect(r.pass).toBe(true);
  });

  describe("a chain that panics after a reducer committed", () => {
    // `fetchUser` sets `error` and emits `loadUser` and an unmocked `log`; `userLoaded` panics.
    const panickingApp = (): FlowApp => {
      const app = makeFlowApp();
      const [fetchUser, userLoaded] = app.reducers;
      if (!fetchUser || !userLoaded) throw new Error("makeFlowApp lost a reducer");
      fetchUser.apply = () => ({
        slots: { error: "loading" },
        emits: [
          { effect: "loadUser", args: [{ id: "u1" }] },
          { effect: "log", args: ["asked"] },
        ],
      });
      userLoaded.apply = () => _stdlib.panic("too many users");
      return app;
    };
    const LEFT = { slots: { error: "loading" }, effects: [{ effect: "log", args: ["asked"] }] };
    const outcome = (app: FlowApp, message: string, left?: Partial<typeof LEFT>) => {
      const { pass, diffAt } = run(app, {
        mocks: { loadUser: { outcome: "ok", value: { id: "u1" } } },
        expect: {
          kind: "panic",
          message,
          ...(left ? { left: { kind: "state", ...LEFT, ...left } } : {}),
        },
      });
      return pass ? "pass" : diffAt;
    };

    it.each<[string, string, Partial<typeof LEFT> | undefined, string]>([
      ["the message alone", "too many", undefined, "pass"],
      ["the message and what was left", "too many", {}, "pass"],
      ["another message", "too few", {}, "(panic)"],
      ["another slot value", "too many", { slots: { error: "" } }, "slots.error"],
      ["no emit", "too many", { effects: [] }, "effects.length"],
    ])("is held to %s", (_, message, left, want) => {
      expect(outcome(panickingApp(), message, left)).toBe(want);
    });

    /** A reducer that appends its name to `error`, so the slot reads which ran, in order. */
    const noting = (name: string, event: ReducerSpec["event"]): ReducerSpec => ({
      name,
      event,
      apply: (live) => ({ slots: { error: `${live.error} ${name}` }, emits: [] }),
    });
    const onAppError = { kind: "lifecycle" as const, name: "app.error" };
    const onLoaded = { kind: "effect" as const, effect: "loadUser", outcome: "ok" as const };

    it("tells app.error, then runs the result's other reducers and the results still queued", () => {
      const app = panickingApp();
      app.reducers.push(noting("alsoLoaded", onLoaded), noting("told", onAppError));
      const fetchUser = app.reducers[0]!;
      fetchUser.apply = () => ({
        slots: { error: "loading" },
        emits: [
          { effect: "loadUser", args: [{ id: "u1" }] },
          { effect: "loadUser", args: [{ id: "u2" }] },
        ],
      });
      const once = "told alsoLoaded";
      expect(
        outcome(app, "too many", { slots: { error: `loading ${once} ${once}` }, effects: [] }),
      ).toBe("pass");
    });

    it("hands app.error the record a mounted app does, and drives what it emits", () => {
      const app = panickingApp();
      const told: unknown[] = [];
      app.reducers.push({
        name: "told",
        event: onAppError,
        apply: (_live, p) => {
          told.push(p.$event);
          return { slots: {}, emits: [{ effect: "log", args: ["told"] }] };
        },
      });
      const effects = [...LEFT.effects, { effect: "log", args: ["told"] }];
      expect(outcome(app, "too many", { effects })).toBe("pass");
      expect(told).toEqual([
        {
          message: "too many users",
          location: 'reducer "userLoaded"',
          category: "reducer",
          "episode-id": { _tag: "None" },
          cause: { _tag: "None" },
        },
      ]);
    });

    it("is held to the first message, and does not tell app.error of its own panic", () => {
      const app = panickingApp();
      let runs = 0;
      app.reducers.push({
        name: "told",
        event: onAppError,
        apply: () => {
          runs++;
          return _stdlib.panic("the log is gone");
        },
      });
      expect(outcome(app, "too many", {})).toBe("pass");
      expect(outcome(app, "the log is gone", {})).toBe("(panic)");
      expect(runs).toBe(2);
    });

    it("is cut where app.error emits what panics again", () => {
      const app = panickingApp();
      app.reducers.push({
        name: "retry",
        event: onAppError,
        apply: () => ({ slots: {}, emits: [{ effect: "loadUser", args: [{ id: "u1" }] }] }),
      });
      expect(outcome(app, "too many")).toBe("(effect chain cut)");
    });

    it("fails for want of the panic when the chain ends without one", () => {
      expect(outcome(makeFlowApp(), "too many", { slots: { error: "" } })).toBe("(panic)");
    });
  });

  it("fails a mocked `err` that no .err reducer handles", () => {
    const app = makeFlowApp();
    app.reducers = app.reducers.filter((r) => r.name !== "userFailed");
    const r = run(app, {
      mocks: { loadUser: { outcome: "err", value: "boom" } },
      expect: expected({ users: {}, error: "" }),
    });
    expect(r.pass).toBe(false);
    expect(r.diffAt).toContain("unhandled");
  });

  /** The flow app, with the reducer named `reducerName` replaced by one that throws `thrown`. */
  const throwing = (reducerName: string, thrown: unknown): FlowApp => {
    const app = makeFlowApp();
    for (const r of app.reducers) {
      if (r.name === reducerName)
        r.apply = () => {
          throw thrown;
        };
    }
    return app;
  };
  const okMock: FlowInput["mocks"] = { loadUser: { outcome: "ok", value: { id: "u1" } } };

  describe.each<[string, string, FlowInput["mocks"]]>([
    ["the target", "fetchUser", okMock],
    ["an .ok reducer", "userLoaded", okMock],
    ["an .err reducer", "userFailed", { loadUser: { outcome: "err", value: "boom" } }],
    [
      "the reducer `app.http` names for a status",
      "signedOut",
      { loadUser: { outcome: "err", value: { status: 401, message: "HTTP 401" } } },
    ],
  ])("a throw from %s", (_from, reducerName, mocks) => {
    it.each<[string, KumikiPanic, string]>([
      ["a panic, as its message", new KumikiPanic("boom"), 'panic: "boom"'],
      ["a panic with no message, as its kind", new KumikiPanic(""), 'panic: "KumikiPanic"'],
    ])("reports %s, as the test's unexpected panic", (_, panic, actual) => {
      const r = run(throwing(reducerName, panic), { mocks, expect: expected({ users: {} }) });
      expect(r).toEqual({
        name: "t",
        pass: false,
        expected: '{"users":{}}',
        actual,
        diffAt: "(unexpected panic)",
      });
    });

    it.each<[string, unknown]>([
      ["an error", new TypeError("x.map is not a function")],
      ["a value", { a: 1 }],
      ["a value with a message", { message: "m" }],
    ])("lets %s that is not a panic out, as a throw in the test's body", (_, thrown) => {
      const go = () => run(throwing(reducerName, thrown), { mocks, expect: expected({}) });
      expect(thrownBy(go)).toBe(thrown);
    });

    it("so a test that expects a panic is not passed by a throw that is not one", () => {
      const fault = new TypeError("x.map is not a function");
      const expectsPanic: FlowInput["expect"] = { kind: "panic", message: "not a function" };
      const go = () => run(throwing(reducerName, fault), { mocks, expect: expectsPanic });
      expect(thrownBy(go)).toBe(fault);
    });
  });

  describe("a mocked `err` whose status `app.http` routes", () => {
    type Outcome = "ok" | "err";
    /** A reducer that appends `<name>:<$1.status>:<$2>` to `log`, and emits `then` if given. */
    const logger = (
      name: string,
      event: FlowApp["reducers"][number]["event"],
      then?: string,
    ): FlowApp["reducers"][number] => ({
      name,
      event,
      apply: (live, p) => ({
        slots: {
          log: [
            ...(live.log as string[]),
            `${name}:${String((p.$1 as { status?: unknown }).status)}:${String(p.$2)}`,
          ],
        },
        emits: then ? [{ effect: then, args: [] }] : [],
      }),
    });
    const lifecycle = (name: string) => ({ kind: "lifecycle" as const, name });
    const onResult = (effect: string, outcome: Outcome) => ({
      kind: "effect" as const,
      effect,
      outcome,
    });

    // `load` emits `fetchMe("u1")`. `app.http` names `signedOut` for a 401, `forbidden` for a 403
    // and, for a 5xx, `refreshFailed`, which is declared on another effect's `.err`.
    const statusApp = (opts: {
      errReducer?: boolean;
      okReducer?: boolean;
      http?: FlowApp["http"] | "none";
      signedOutEmits?: string;
      cacheCleared?: boolean;
      unflagged?: boolean;
    }): FlowApp => ({
      slots: { log: { value: [] } },
      live: {},
      effects: { fetchMe: { cap: "http.get", ...(opts.unflagged ? {} : { httpError: true }) } },
      caps: [],
      http:
        opts.http === "none"
          ? undefined
          : (opts.http ?? { on401: "signedOut", on403: "forbidden", on5xx: "refreshFailed" }),
      reducers: [
        {
          name: "load",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: {}, emits: [{ effect: "fetchMe", args: ["u1"] }] }),
        },
        ...(opts.errReducer ? [logger("meFailed", onResult("fetchMe", "err"))] : []),
        ...(opts.okReducer ? [logger("meLoaded", onResult("fetchMe", "ok"))] : []),
        logger("signedOut", lifecycle("app.http-401"), opts.signedOutEmits),
        logger("forbidden", lifecycle("app.http-403")),
        logger("refreshFailed", onResult("refresh", "err")),
        ...(opts.cacheCleared ? [logger("cacheCleared", onResult("clearCache", "ok"))] : []),
      ],
    });

    /** Runs `load` with `fetchMe` mocked, and `others` besides, expecting `log` and `effects`. */
    const flow = (
      app: FlowApp,
      mock: { outcome: Outcome; status: number },
      log: string[],
      effects: Emit[] = [],
      others: FlowInput["mocks"] = {},
    ) => {
      _stdlib.resetLive(app.live, app.slots, { log: [] });
      const { outcome, status } = mock;
      const result = _stdlib.runReducerTestFlow({
        name: "t",
        app,
        target: "load",
        el: {},
        mocks: { ...others, fetchMe: { outcome, value: { status, message: `HTTP ${status}` } } },
        expect: expected(
          { log },
          effects.map((e) => ({ ...e, argsSpecified: true })),
        ),
      });
      return { written: app.live.log, result };
    };

    it.each<[string, Parameters<typeof statusApp>[0], number, string[]]>([
      ["runs the reducer `on-401` names on a 401", {}, 401, ["signedOut:401:fetchMe"]],
      ["runs the reducer `on-403` names on a 403", {}, 403, ["forbidden:403:fetchMe"]],
      [
        "runs the reducer `on-5xx` names on a 503, though it is declared on another effect's .err",
        {},
        503,
        ["refreshFailed:503:u1"],
      ],
      [
        "runs it after the effect's own .err reducer, with the same binds",
        { errReducer: true },
        401,
        ["meFailed:401:u1", "signedOut:401:fetchMe"],
      ],
      [
        "runs it once when it is the effect's own .err reducer",
        { errReducer: true, http: { on401: "meFailed" } },
        401,
        ["meFailed:401:u1"],
      ],
    ])("%s", (_, opts, status, log) => {
      const { written, result } = flow(statusApp(opts), { outcome: "err", status }, log);
      expect(written).toEqual(log);
      expect(result.pass).toBe(true);
    });

    it.each<[string, FlowInput["mocks"], string[], Emit[]]>([
      [
        "leaving one no mock answers residual",
        {},
        ["signedOut:401:fetchMe"],
        [{ effect: "clearCache", args: [] }],
      ],
      [
        "delivering one a mock answers to its reducers",
        { clearCache: { outcome: "ok", value: { status: 204 } } },
        ["signedOut:401:fetchMe", "cacheCleared:204:null"],
        [],
      ],
    ])("goes on with the handler's emits, %s", (_, others, log, residual) => {
      const app = statusApp({ signedOutEmits: "clearCache", cacheCleared: true });
      const { written, result } = flow(app, { outcome: "err", status: 401 }, log, residual, others);
      expect(written).toEqual(log);
      expect(result.pass).toBe(true);
    });

    it.each<[string, Parameters<typeof statusApp>[0], number]>([
      ["a status `app.http` names no reducer for", {}, 404],
      ["a 401 when `app.http` names no handler", { http: { on403: "forbidden" } }, 401],
      ["a 401 when the app has no `app.http`", { http: "none" }, 401],
      ["a 401 of an effect not flagged `httpError`", { unflagged: true }, 401],
    ])("still fails %s, which no .err reducer takes, as unhandled", (_, opts, status) => {
      const { written, result } = flow(statusApp(opts), { outcome: "err", status }, []);
      expect(written).toEqual([]);
      expect(result.pass).toBe(false);
      expect(result.actual).toBe("unhandled effect error: fetchMe (no .err reducer)");
    });

    it("leaves an `ok` result that carries a status to the .ok reducers", () => {
      const log = ["meLoaded:401:u1"];
      const { written, result } = flow(
        statusApp({ okReducer: true }),
        { outcome: "ok", status: 401 },
        log,
      );
      expect(written).toEqual(log);
      expect(result.pass).toBe(true);
    });
  });
});

describe("runPropertyTest", () => {
  it("genValue keeps an Int within its [min, max] bounds", () => {
    const seq = [0, 0.25, 0.5, 0.75, 0.999];
    let i = 0;
    const rng = () => seq[i++ % seq.length] as number;
    for (let k = 0; k < 20; k++) {
      const v = _stdlib.genValue({ t: "Int", min: 0, max: 100 }, rng) as number;
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });

  it("genValue Text honors minLen and maxLen", () => {
    let a = 1;
    const rng = () => {
      a = (a * 1103515245 + 12345) & 0x7fffffff;
      return a / 0x7fffffff;
    };
    for (let k = 0; k < 20; k++) {
      const v = _stdlib.genValue({ t: "Text", minLen: 1, maxLen: 5 }, rng) as string;
      expect(v.length).toBeGreaterThanOrEqual(1);
      expect(v.length).toBeLessThanOrEqual(5);
    }
  });

  it.each([
    { written: "no count", input: {}, runs: 100 },
    { written: "count: undefined", input: { count: undefined }, runs: 100 },
    { written: "count: 1", input: { count: 1 }, runs: 1 },
    { written: "count: 10000", input: { count: 10_000 }, runs: 10_000 },
  ])("runs $runs cases for $written", ({ input, runs }) => {
    let calls = 0;
    const r = _stdlib.runPropertyTest({
      name: "counted",
      vars: { n: { t: "Int", min: 0, max: 10 } },
      trial: () => {
        calls += 1;
        return true;
      },
      ...input,
    });
    expect([r.pass, r.cases, calls]).toEqual([true, runs, runs]);
  });

  // The invariant fails on every input, so a count that ran a case would report a
  // counterexample and one that ran none would report a pass.
  it.each([
    { count: 0, shown: "0" },
    { count: 0.5, shown: "0.5" },
    { count: -3, shown: "-3" },
    { count: -0, shown: "-0" },
    { count: Number.NaN, shown: "NaN" },
    { count: Number.POSITIVE_INFINITY, shown: "Infinity" },
    { count: "5", shown: '"5"' },
    { count: 5n, shown: "5n" },
    { count: null, shown: "null" },
  ])("fails a count of $shown without running a case, naming the count", ({ count, shown }) => {
    let calls = 0;
    const r = _stdlib.runPropertyTest({
      name: "bad-count",
      vars: { n: { t: "Int", min: 0, max: 10 } },
      trial: () => {
        calls += 1;
        return false;
      },
      count: count as number,
    });
    expect(r).toEqual({
      name: "bad-count",
      pass: false,
      expected: "count is a whole number, 1 or more",
      actual: `count = ${shown}`,
      diffAt: "(count)",
      cases: 0,
    });
    expect(calls).toBe(0);
  });

  it("fails with a counterexample when the invariant is violated", () => {
    const r = _stdlib.runPropertyTest({
      name: "too-big",
      vars: { n: { t: "Int", min: 0, max: 100 } },
      trial: (b) => (b.n as number) < 5,
    });
    expect(r.pass).toBe(false);
    expect(r.actual).toContain("counterexample");
    expect(r.cases).toBeGreaterThanOrEqual(1);
  });

  it("counts a thrown invariant as a failure, not a crash", () => {
    const r = _stdlib.runPropertyTest({
      name: "throws",
      vars: { n: { t: "Int", min: 0, max: 10 } },
      trial: () => {
        throw new Error("boom");
      },
    });
    expect(r.pass).toBe(false);
  });

  it("yields the same counterexample for the same seed", () => {
    const mk = () =>
      _stdlib.runPropertyTest({
        name: "same",
        vars: { n: { t: "Int", min: 0, max: 100 } },
        trial: (b) => (b.n as number) < 5,
        seed: 42,
      });
    expect(mk().actual).toBe(mk().actual);
  });

  it("shrinks a failing List to the shortest length that still fails", () => {
    const r = _stdlib.runPropertyTest({
      name: "short-list",
      vars: { xs: { t: "List", elem: { t: "Int", min: 0, max: 9 } } },
      trial: (b) => (b.xs as unknown[]).length < 3,
      seed: 7,
    });
    expect(r.pass).toBe(false);
    const m = JSON.parse((r.actual ?? "").replace(/^.*?(\{.*\})$/, "$1")) as { xs: unknown[] };
    expect(m.xs.length).toBe(3);
  });
});
