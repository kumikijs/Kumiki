import type { ReducerSpec } from "@kumikijs/runtime";
import { _stdlib } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";

/**
 * An app of one reducer on `event`, which keeps the `$event` it is handed in `seen` and the `$el`
 * in `seenEl`.
 */
function keeperApp(event: ReducerSpec["event"]) {
  const keep: ReducerSpec = {
    name: "keep",
    event,
    apply: (_live, payload) => ({
      slots: { seen: payload.$event, seenEl: payload.$el },
      emits: [],
    }),
  };
  return {
    live: {} as Record<string, unknown>,
    slots: { seen: { value: null }, seenEl: { value: null } },
    reducers: [keep],
    effects: {},
    caps: [],
    http: undefined,
  };
}

type KeeperApp = ReturnType<typeof keeperApp>;

type Run = (app: KeeperApp, written: Record<string, unknown>) => Record<string, unknown>;

// How a reducer-test with mocks and a property-test's `run-reducer` run the reducer on a test's
// `given.event`, answering the slots it wrote. A reducer-test without mocks runs it in generated
// code, which the compiler's tests cover.
const RUNTIME_RUNNERS: [string, Run][] = [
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
      return app.live;
    },
  ],
  ["run-reducer", (app, written) => _stdlib.runReducerStep(app, undefined, "keep", written).slots],
];

// How each runner hands a test's `given.event` to the reducer it runs as `$event`. The generated
// reducer-test hands it what `testPayload` answers.
const RUNNERS: [string, (app: KeeperApp, written: Record<string, unknown>) => unknown][] = [
  [
    "a reducer-test",
    (app, written) => {
      const [keep] = app.reducers;
      if (!keep) throw new Error("the app has no reducer");
      return _stdlib.testPayload(keep, written).$event;
    },
  ],
  ...RUNTIME_RUNNERS.map(([runner, run]): [string, Run] => [
    runner,
    (app, written) => run(app, written).seen as Record<string, unknown>,
  ]),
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
    written: { message: "boom", "episode-id": { _tag: "Some", _0: "e1" } },
    seen: { ...BLANK_PANIC, message: "boom", "episode-id": { _tag: "Some", _0: "e1" } },
  },
  {
    when: "an app.error reducer is given a pattern, as an invariant that runs both kinds writes it",
    event: APP_ERROR,
    written: { message: "boom", pattern: "/items/:id" },
    seen: { ...BLANK_PANIC, message: "boom" },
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
    written: { pattern: "/other", category: "tile-render" },
    seen: { ...BLANK_PANIC, pattern: "/other", category: "tile-render" },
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

describe("a test's given.event, as the reducer it runs reads it as $el", () => {
  it.each(
    RUNTIME_RUNNERS.flatMap(([runner, run]) =>
      [
        { when: "an app.error reducer is given no field", event: APP_ERROR, written: {} },
        {
          when: "an app.error reducer is given a message",
          event: APP_ERROR,
          written: { message: "boom" },
        },
        { when: "a route.error reducer is given no field", event: ITEM_ERROR, written: {} },
      ].map((c) => ({ runner, run, ...c })),
    ),
  )("in $runner, when $when, holds only the written fields", ({ run, event, written }) => {
    expect(run(keeperApp(event), written).seenEl).toEqual(written);
  });
});

describe("a field the reducer's $event type does not declare", () => {
  const someMessage = { _tag: "Some", _0: { message: "boom" } };
  const NOT_DECLARED: {
    when: string;
    event: ReducerSpec["event"];
    written: unknown;
    why: string;
  }[] = [
    {
      when: "an app.error reducer is given a misspelt field",
      event: APP_ERROR,
      written: { mesage: "boom" },
      why: 'field "mesage", which PanicInfo does not declare',
    },
    {
      when: "a route.error reducer is given a misspelt field",
      event: ITEM_ERROR,
      written: { pattern: "/items/:id", mesage: "boom" },
      why: 'field "mesage", which RouteErrorInfo does not declare',
    },
    {
      when: "an app.error reducer is given its fields inside a Some",
      event: APP_ERROR,
      written: someMessage,
      why: 'field "_tag", which PanicInfo does not declare',
    },
    {
      when: "an app.error reducer is given a Text",
      event: APP_ERROR,
      written: "boom",
      why: 'given.event hands reducer "keep" "boom", which is not a PanicInfo',
    },
  ];

  it.each(
    RUNNERS.flatMap(([runner, run]) => NOT_DECLARED.map((c) => ({ runner, run, ...c }))),
  )("in $runner, when $when, fails the test", ({ run, event, written, why }) => {
    expect(() => run(keeperApp(event), written as Record<string, unknown>)).toThrow(why);
  });

  it("is handed as written to a reducer whose trigger declares no type", () => {
    const [keep] = keeperApp({ kind: "ui", ev: "click" }).reducers;
    if (!keep) throw new Error("the app has no reducer");
    expect(_stdlib.testPayload(keep, { mesage: "boom" }).$event).toEqual({ mesage: "boom" });
  });
});
