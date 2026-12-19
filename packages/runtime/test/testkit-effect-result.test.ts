import type { ReducerSpec } from "@kumikijs/runtime";
import { _stdlib } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";

/** An app of one reducer on `persist.<outcome>`, which keeps the payload it is handed in `seen`. */
function resultApp(outcome: "ok" | "err") {
  const keep: ReducerSpec = {
    name: "keep",
    event: { kind: "effect", effect: "persist", outcome },
    apply: (_live, payload) => ({ slots: { seen: { ...payload } }, emits: [] }),
  };
  return {
    live: {} as Record<string, unknown>,
    slots: { seen: { value: null } },
    reducers: [keep],
    effects: {},
    caps: [],
    http: undefined,
  };
}

type ResultApp = ReturnType<typeof resultApp>;

// Each way a test runs a reducer on its `given.event`, answering what the reducer was handed.
const RUNNERS: [string, (app: ResultApp, written: Record<string, unknown>) => unknown][] = [
  [
    "a reducer-test",
    (app, written) => {
      const [keep] = app.reducers;
      if (!keep) throw new Error("the app has no reducer");
      return _stdlib.testPayload(keep, written);
    },
  ],
  [
    "a reducer-test with mocks",
    (app, written) => {
      _stdlib.resetLive(app.live, app.slots, {});
      _stdlib.runReducerTestFlow({
        name: "t",
        app,
        target: "keep",
        el: written,
        mocks: {},
        expect: { kind: "state", slots: {}, effects: [] },
      });
      return app.live.seen;
    },
  ],
  [
    "run-reducer",
    (app, written) => _stdlib.runReducerStep(app, undefined, "keep", written).slots.seen,
  ],
];

describe("a test hands an effect's outcome to its reducer by position, as a delivered result is", () => {
  it.each(RUNNERS)("in %s, .err's error and key", (_, run) => {
    expect(run(resultApp("err"), { error: "disk full", key: "draft" })).toEqual({
      $1: "disk full",
      $2: "draft",
    });
  });

  it.each(RUNNERS)("in %s, .ok's value and key", (_, run) => {
    expect(run(resultApp("ok"), { value: 7, key: "n" })).toEqual({ $1: 7, $2: "n" });
  });

  it.each(RUNNERS)("in %s, nothing but the two positions", (_, run) => {
    expect(run(resultApp("err"), { error: "x", el: "y", value: "z" })).toEqual({
      $1: "x",
      $2: undefined,
    });
  });
});
