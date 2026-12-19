import { _stdlib, KumikiPanic } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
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

/** A one-reducer app whose `go` panics with "boom" when `panics`, and otherwise writes `n`. */
const flowApp = (panics: boolean): FlowApp => ({
  slots: { n: { value: 0 } },
  live: { n: 0 },
  effects: {},
  caps: [],
  http: undefined,
  reducers: [
    {
      name: "go",
      event: { kind: "ui", ev: "click" },
      apply: () => {
        if (panics) throw new KumikiPanic("boom");
        return { slots: { n: 1 }, emits: [] };
      },
    },
  ],
});

const UNEVALUATED = { kind: "unevaluated", panic: "x" } as const;

describe.each<[string, boolean]>([
  ["panicked", true],
  ["wrote its slots", false],
])("an expectation that did not evaluate, where the reducer %s", (_, panics) => {
  const failure = {
    name: "t",
    pass: false,
    expected: "an expect that evaluates",
    actual: 'panic: "x"',
    diffAt: "(expect)",
  };

  it("fails runReducerTest at (expect), with the expectation's panic", () => {
    const r = _stdlib.runReducerTest({
      name: "t",
      target: "go",
      slotMetas: {},
      givenSlots: { n: 0 },
      result: panics ? null : { slots: { n: 1 }, emits: [] },
      panic: panics ? "boom" : null,
      expect: UNEVALUATED,
    });
    expect(r).toEqual(failure);
  });

  it("fails runReducerTestFlow at (expect), with the expectation's panic", () => {
    const r = _stdlib.runReducerTestFlow({
      name: "t",
      app: flowApp(panics),
      target: "go",
      el: {},
      mocks: {},
      expect: UNEVALUATED,
    });
    expect(r).toEqual(failure);
  });
});
