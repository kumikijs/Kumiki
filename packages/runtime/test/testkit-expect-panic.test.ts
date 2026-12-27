import { _stdlib, KumikiPanic } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "./helpers/console.ts";
import { thrownBy } from "./helpers/thrown.ts";

type Expectation = ReturnType<Parameters<typeof _stdlib.reducerExpect>[0]>;
type FlowApp = Parameters<typeof _stdlib.runReducerTestFlow>[0]["app"];

const throwing =
  (thrown: unknown): (() => Expectation) =>
  () => {
    throw thrown;
  };

describe("reducerExpect", () => {
  it("hands back the expectation it builds", () => {
    const state: Expectation = { kind: "state", slots: { n: 1 }, effects: [] };
    expect(_stdlib.reducerExpect(() => state)).toBe(state);
  });

  it.each<[string, KumikiPanic, string]>([
    ["a panic, as its message", new KumikiPanic("x"), "x"],
    ["a panic with no message, as its kind", new KumikiPanic(""), "KumikiPanic"],
  ])("hands back %s, as an expectation that did not evaluate", (_, panic, message) => {
    expect(_stdlib.reducerExpect(throwing(panic))).toEqual({ kind: "unevaluated", panic: message });
  });

  // What a fault in the compiler or the runtime might throw: not a panic, and not always an `Error`.
  it.each<[string, unknown]>([
    ["an error", new TypeError("x.map is not a function")],
    ["a value", { a: 1 }],
    ["a value with a message", { message: "m" }],
  ])("lets %s that is not a panic out, as a throw in the test's body", (_, thrown) => {
    expect(thrownBy(() => _stdlib.reducerExpect(throwing(thrown)))).toBe(thrown);
  });
});

/** What `go` does: panic with "boom", write `n`, or throw a fault that is not a panic. */
type Go = "panics" | "writes" | "faults";

const FAULT = new TypeError("x.map is not a function");

/** The one slot, `n`; when `capped`, its refinement refuses anything but 0. */
const slotsOf = (capped = false): FlowApp["slots"] => ({
  n: capped
    ? { value: 0, refine: (v) => v === 0, refineKind: "between", refineArgs: [0, 0] }
    : { value: 0 },
});

/** A one-reducer app whose `go` does what `go` says. */
const flowApp = (go: Go, capped = false): FlowApp => ({
  slots: slotsOf(capped),
  live: { n: 0 },
  effects: {},
  caps: [],
  http: undefined,
  reducers: [
    {
      name: "go",
      event: { kind: "ui", ev: "click" },
      apply: () => {
        if (go === "panics") throw new KumikiPanic("boom");
        if (go === "faults") throw FAULT;
        return { slots: { n: 1 }, emits: [] };
      },
    },
  ],
});

describe("an expected panic", () => {
  const EMPTY = {
    name: "t",
    pass: false,
    expected: "a part of the panic's message",
    actual: 'expect.panic = ""',
    diffAt: "(panic)",
  };

  it.each<[string, string, Go, object]>([
    ["passes on a part of the message", "oo", "panics", { pass: true }],
    ["fails on a text the message lacks", "bam", "panics", { pass: false, diffAt: "(panic)" }],
    ["fails on the empty text, which every message contains", "", "panics", EMPTY],
    ["fails on the empty text where nothing panicked", "", "writes", EMPTY],
  ])("%s, with and without mocks", (_, message, go, outcome) => {
    const expected: Expectation = { kind: "panic", message };
    const mocked = _stdlib.runReducerTestFlow({
      name: "t",
      app: flowApp(go),
      target: "go",
      el: {},
      mocks: {},
      expect: expected,
    });
    const unmocked = _stdlib.runReducerTest({
      name: "t",
      target: "go",
      slotMetas: slotsOf(),
      givenSlots: { n: 0 },
      result: go === "panics" ? null : { slots: { n: 1 }, emits: [] },
      panic: go === "panics" ? "boom" : null,
      expect: expected,
    });
    expect(mocked).toMatchObject(outcome);
    expect(unmocked).toMatchObject(outcome);
  });
});

const UNEVALUATED = { kind: "unevaluated", panic: "x" } as const;

const FAILURE = {
  name: "t",
  pass: false,
  expected: "an expect that evaluates",
  actual: 'panic: "x"',
  diffAt: "(expect)",
};

const flow = (app: FlowApp): ReturnType<typeof _stdlib.runReducerTestFlow> =>
  _stdlib.runReducerTestFlow({
    name: "t",
    app,
    target: "go",
    el: {},
    mocks: {},
    expect: UNEVALUATED,
  });

describe.each<[string, Exclude<Go, "faults">, number]>([
  ["panicked", "panics", 0],
  ["wrote its slots", "writes", 1],
])("an expectation that did not evaluate, where the reducer %s", (_, go, n) => {
  it("fails runReducerTest at (expect), with the expectation's panic", () => {
    const r = _stdlib.runReducerTest({
      name: "t",
      target: "go",
      slotMetas: slotsOf(),
      givenSlots: { n: 0 },
      result: go === "panics" ? null : { slots: { n: 1 }, emits: [] },
      panic: go === "panics" ? "boom" : null,
      expect: UNEVALUATED,
    });
    expect(r).toEqual(FAILURE);
  });

  it("runs the reducer, then fails runReducerTestFlow at (expect), with the expectation's panic", () => {
    const app = flowApp(go);
    expect(flow(app)).toEqual(FAILURE);
    expect(app.live.n).toBe(n);
  });
});

describe("an expectation that did not evaluate, where the reducer faulted or its batch was refused", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // The guard on `expect` is for a panic in it; a fault in the reducer is a throw in the test's
  // body whether or not the test mocks an effect.
  it("lets a fault in the reducer out of runReducerTestFlow, as it is", () => {
    expect(thrownBy(() => flow(flowApp("faults")))).toBe(FAULT);
  });

  const REJECTED =
    '[kumiki] reducer "go" was rejected: slot "n" cannot hold 1 (between(0, 0)). No slot was written and no effect was emitted.';

  it("reports the batch the slots refuse in runReducerTest, then fails at (expect)", () => {
    const errors = captureConsole("error");
    const r = _stdlib.runReducerTest({
      name: "t",
      target: "go",
      slotMetas: slotsOf(true),
      givenSlots: { n: 0 },
      result: { slots: { n: 1 }, emits: [] },
      panic: null,
      expect: UNEVALUATED,
    });
    expect(r).toEqual(FAILURE);
    expect(errors).toEqual([REJECTED]);
  });

  it("reports the batch the slots refuse in runReducerTestFlow, then fails at (expect)", () => {
    const errors = captureConsole("error");
    expect(flow(flowApp("writes", true))).toEqual(FAILURE);
    expect(errors).toEqual([REJECTED]);
  });
});
