import type { ReducerSpec, ReplayApp } from "@kumikijs/runtime";
import { _stdlib } from "@kumikijs/runtime";

export type KeeperApp = ReplayApp;

/**
 * An app of one reducer on `event`, which keeps the `$event` it is handed in `seen`, the `$el` in
 * `seenEl` and the `$route` in `seenRoute`.
 */
export function keeperApp(event: ReducerSpec["event"]): KeeperApp {
  const keep: ReducerSpec = {
    name: "keep",
    event,
    apply: (_live, payload) => ({
      slots: { seen: payload.$event, seenEl: payload.$el, seenRoute: payload.$route },
      emits: [],
    }),
  };
  return {
    live: {} as Record<string, unknown>,
    slots: { seen: { value: null }, seenEl: { value: null }, seenRoute: { value: null } },
    reducers: [keep],
    effects: {},
    caps: [],
    http: undefined,
  };
}

/**
 * Runs the app's reducer on a test's `given.event` (`written`) after seeding `given.slots`
 * (`seed`), answering the slots it wrote.
 */
export type Run = (
  app: KeeperApp,
  written: Record<string, unknown>,
  seed?: Record<string, unknown>,
) => Record<string, unknown>;

/** The one reducer of a keeper app. */
function keepOf(app: KeeperApp): ReducerSpec {
  const [keep] = app.reducers;
  if (!keep) throw new Error("the app has no reducer");
  return keep;
}

// How a reducer-test with mocks and a property-test's `run-reducer` run the reducer.
export const RUNTIME_RUNNERS: [string, Run][] = [
  [
    "a reducer-test with mocks",
    (app, written, seed = {}) => {
      _stdlib.resetLive(app.live, app.slots, seed);
      _stdlib.runReducerTestFlow({
        name: "t",
        app,
        target: "keep",
        el: written,
        mocks: {},
        expect: { kind: "state", slots: {}, effects: [] },
      });
      return app.live;
    },
  ],
  [
    "run-reducer",
    (app, written, seed = {}) =>
      _stdlib.runReducerStep(app, { slots: seed }, "keep", written).slots,
  ],
];

// Every runner: a reducer-test without mocks runs its reducer in generated code, which resets the
// table and applies the reducer to what `testPayload` answers, as here.
export const RUNNERS: [string, Run][] = [
  [
    "a reducer-test",
    (app, written, seed = {}) => {
      _stdlib.resetLive(app.live, app.slots, seed);
      const keep = keepOf(app);
      return keep.apply(app.live, _stdlib.testPayload(keep, written, app.live)).slots;
    },
  ],
  ...RUNTIME_RUNNERS,
];

/** What `testPayload` answers for the reducer of an app on `event`. */
export function payloadOf(
  event: ReducerSpec["event"],
  written: Record<string, unknown>,
): Record<string, unknown> {
  const app = keeperApp(event);
  _stdlib.resetLive(app.live, app.slots, {});
  return _stdlib.testPayload(keepOf(app), written, app.live);
}
