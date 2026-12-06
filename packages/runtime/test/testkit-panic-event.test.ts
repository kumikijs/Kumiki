import type { ReducerSpec } from "@kumikijs/runtime";
import { _stdlib } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";

/** An app of one reducer on `event`, which keeps the `$event` it is handed in `seen`. */
function keeperApp(event: ReducerSpec["event"]) {
  const keep: ReducerSpec = {
    name: "keep",
    event,
    apply: (_live, payload) => ({ slots: { seen: payload.$event }, emits: [] }),
  };
  return {
    live: {} as Record<string, unknown>,
    slots: { seen: { value: null } },
    reducers: [keep],
    effects: {},
    caps: [],
  };
}

type KeeperApp = ReturnType<typeof keeperApp>;

// How a reducer-test without mocks, a reducer-test with mocks and a property-test's
// `run-reducer` hand a test's `given.event` to the reducer they run.
const RUNNERS: [string, (app: KeeperApp, written: Record<string, unknown>) => unknown][] = [
  [
    "a reducer-test",
    (app, written) => {
      const [keep] = app.reducers;
      if (!keep) throw new Error("the app has no reducer");
      return _stdlib.testEvent(keep, written);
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

const NONE = { _tag: "None" };
const BLANK_PANIC = {
  message: "",
  location: "",
  "episode-id": NONE,
  cause: NONE,
  category: "unknown",
};
const APP_ERROR = { kind: "lifecycle", name: "app.error" } as const;
const ITEM_ERROR = { kind: "lifecycle", name: 'route.error("/items/:id")' } as const;

const CASES: {
  when: string;
  event: ReducerSpec["event"];
  written: Record<string, unknown>;
  seen: unknown;
}[] = [
  {
    when: "an app.error reducer is given no field",
    event: APP_ERROR,
    written: {},
    seen: BLANK_PANIC,
  },
  {
    when: "an app.error reducer is given some fields",
    event: APP_ERROR,
    written: { message: "boom", "episode-id": { _tag: "Some", value: "e1" } },
    seen: { ...BLANK_PANIC, message: "boom", "episode-id": { _tag: "Some", value: "e1" } },
  },
  {
    when: "a route.error reducer is given no field",
    event: ITEM_ERROR,
    written: {},
    seen: { ...BLANK_PANIC, pattern: "/items/:id" },
  },
  {
    when: "a route.error reducer is given its pattern",
    event: ITEM_ERROR,
    written: { pattern: "/other", category: "render" },
    seen: { ...BLANK_PANIC, pattern: "/other", category: "render" },
  },
  {
    when: "a ui reducer is given no field",
    event: { kind: "ui", ev: "click" },
    written: {},
    seen: {},
  },
  {
    when: "a route.enter reducer is given a field",
    event: { kind: "lifecycle", name: 'route.enter("/items/:id")' },
    written: { n: 1 },
    seen: { n: 1 },
  },
];

describe("a test's given.event, as the reducer it runs reads it", () => {
  it.each(
    RUNNERS.flatMap(([runner, run]) => CASES.map((c) => ({ runner, run, ...c }))),
  )("in $runner, when $when", ({ run, event, written, seen }) => {
    expect(run(keeperApp(event), written)).toEqual(seen);
  });
});
