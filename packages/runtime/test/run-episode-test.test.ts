import type {
  EffectResult,
  EffectSpec,
  Episode,
  EpisodeLogEntry,
  EpisodeMockPolicy,
  ReplayEvent,
  ReplayReport,
  TestResult,
} from "@kumikijs/runtime";
import { _stdlibTest, dispatchFault, replayEpisodes } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { bytes } from "./helpers/bytes.ts";
import {
  type LoggedMount,
  mountLogged,
  type ReplayableApp,
  recordAwaited,
  recordDispatch,
  recordedLabels,
  replayableApp,
  replayedLabels,
  replayInto,
  replayRecorded,
} from "./helpers/episode-apps.ts";

function makeCounterApp(): ReplayableApp {
  return replayableApp({
    slots: { count: { value: 0 } },
    reducers: [
      {
        name: "inc",
        event: { kind: "ui", ev: "click" },
        apply: (live) => ({ slots: { count: (live.count as number) + 1 }, emits: [] }),
      },
      {
        name: "dec",
        event: { kind: "ui", ev: "click" },
        apply: (live) => ({ slots: { count: (live.count as number) - 1 }, emits: [] }),
      },
    ],
  });
}

/** The counter app whose `inc` throws on every replay. */
function makePanickingCounterApp(): ReplayableApp {
  const app = makeCounterApp();
  app.reducers[0]!.apply = () => {
    throw new Error("kaboom");
  };
  return app;
}

/** `start` emits `loadUser` `emits` times, with `{id: 1}`, `{id: 2}` and on. */
function makeLoadUserApp(emits = 1): ReplayableApp {
  return replayableApp({
    slots: { user: { value: null as unknown }, error: { value: null as unknown } },
    effects: {
      loadUser: {
        name: "loadUser",
        cap: "",
        invoke: async () => ({ kind: "ok", value: null }),
      },
    },
    reducers: [
      {
        name: "start",
        event: { kind: "ui", ev: "click" },
        apply: () => ({
          slots: {},
          emits: Array.from({ length: emits }, (_, i) => ({
            effect: "loadUser",
            args: [{ id: i + 1 }],
          })),
        }),
      },
      {
        name: "setUser",
        event: { kind: "effect", effect: "loadUser", outcome: "ok" },
        apply: (_live, payload) => ({ slots: { user: payload.$1 }, emits: [] }),
      },
      {
        name: "setError",
        event: { kind: "effect", effect: "loadUser", outcome: "err" },
        apply: (_live, payload) => ({ slots: { error: payload.$1 }, emits: [] }),
      },
    ],
  });
}

const incEpisode = (after: number): EpisodeLogEntry => ({
  id: `ep_${after}`,
  trigger: { kind: "ui.click", target: "IncBtn" },
  status: "completed",
  steps: [
    {
      kind: "reducer",
      name: "inc",
      "slot-diffs": [{ name: "count", before: after - 1, after }],
      emits: [],
    },
    { kind: "signal-update", "dirty-slots": ["count"] },
  ],
});

/** The name every episode-test below runs under. */
const TEST = "replay";

/** What an episode-test's `expect` names. */
type EpisodeExpect = Parameters<typeof _stdlibTest.runEpisodeTest>[0]["expect"];

/** `runEpisodeTest` replaying `episodes` against `app` under `mocks`. */
function episodeTest(
  app: ReplayableApp,
  episodes: EpisodeLogEntry[],
  ex: EpisodeExpect,
  mocks: Record<string, EpisodeMockPolicy> = {},
): TestResult {
  return _stdlibTest.runEpisodeTest({ name: TEST, app, episodes, mocks, expect: ex });
}

/** How an episode-test fails a check it makes on the log ahead of every `expect`. */
const failedOnEpisodes =
  (expected: string) =>
  (actual: string): TestResult => ({
    name: TEST,
    pass: false,
    expected,
    actual,
    diffAt: "episodes",
  });

/** An `ssr.hydrate` bootstrap, whose trigger carries no payload, recorded as `steps`. */
const bootstrap = (id: string, steps: EpisodeLogEntry["steps"]): EpisodeLogEntry => ({
  id,
  trigger: { kind: "ssr.hydrate", target: "/" },
  status: "completed",
  steps,
});

describe("_stdlibTest.runEpisodeTest", () => {
  it("PASSES when replay reaches the same final slots as the log (slots-equal: from-log)", () => {
    const app = makeCounterApp();
    const episodes = [incEpisode(1), incEpisode(2), incEpisode(3)];
    const result = _stdlibTest.runEpisodeTest({
      name: "counter-replay",
      app,
      episodes,
      mocks: {},
      expect: { slotsEqual: "from-log", noPanics: true },
    });
    expect(result.pass).toBe(true);
    expect(app.live?.count).toBe(3);
  });

  it("FAILS when reducer logic now produces a different final slot value", () => {
    const app = makeCounterApp();
    app.reducers[0]!.apply = (live) => ({ slots: { count: live.count as number }, emits: [] });
    const episodes = [incEpisode(1), incEpisode(2)];
    const result = _stdlibTest.runEpisodeTest({
      name: "counter-replay-tamper",
      app,
      episodes,
      mocks: {},
      expect: { slotsEqual: "from-log" },
    });
    expect(result.pass).toBe(false);
    expect(result.diffAt).toBe("slots.count");
    expect(result.leaf).toEqual({ expected: 2, actual: 0 });
  });

  it("replays recorded effect-end via mocks={effect: from-log} so the .ok reducer fires", () => {
    const app = makeLoadUserApp();
    const episode: EpisodeLogEntry = {
      id: "ep_load",
      trigger: { kind: "ui.click", target: "LoadBtn" },
      status: "completed",
      steps: [
        {
          kind: "reducer",
          name: "start",
          "slot-diffs": [],
          emits: ["loadUser"],
        },
        { kind: "effect-start", name: "loadUser", args: { id: 1 } },
        { kind: "effect-end", name: "loadUser", result: "ok", value: { id: 1, name: "Ada" } },
        {
          kind: "reducer",
          name: "setUser",
          "slot-diffs": [{ name: "user", before: null, after: { id: 1, name: "Ada" } }],
          emits: [],
        },
        { kind: "signal-update", "dirty-slots": ["user"] },
      ],
    };
    const mocks: Record<string, EpisodeMockPolicy> = { loadUser: { policy: "from-log" } };
    const result = _stdlibTest.runEpisodeTest({
      name: "load-user-replay",
      app,
      episodes: [episode],
      mocks,
      expect: { slotsEqual: "from-log", noPanics: true },
    });
    expect(result.pass).toBe(true);
    expect(app.live?.user).toEqual({ id: 1, name: "Ada" });
  });

  it("FAILS expect.no-panics when a reducer throws during replay", () => {
    const result = _stdlibTest.runEpisodeTest({
      name: "panic-replay",
      app: makePanickingCounterApp(),
      episodes: [incEpisode(1)],
      mocks: {},
      expect: { noPanics: true },
    });
    expect(result.pass).toBe(false);
    expect(result.diffAt).toBe("panics");
    expect(result.actual).toContain("kaboom");
  });

  it("mocks={effect: ignore} drops the effect — neither .ok nor .err fires", () => {
    const app = makeLoadUserApp();
    const episode: EpisodeLogEntry = {
      id: "ep_load2",
      trigger: { kind: "ui.click", target: "LoadBtn" },
      status: "completed",
      steps: [
        { kind: "reducer", name: "start", "slot-diffs": [], emits: ["loadUser"] },
        { kind: "effect-end", name: "loadUser", result: "ok", value: { id: 1 } },
      ],
    };
    const result = _stdlibTest.runEpisodeTest({
      name: "ignore-replay",
      app,
      episodes: [episode],
      mocks: { loadUser: { policy: "ignore" } },
      expect: { slotsEqual: { user: null, error: null }, noPanics: true },
    });
    expect(result.pass).toBe(true);
    expect(app.live?.user).toBe(null);
  });
});

/**
 * A `loadUser` that failed, recorded while `setError` caught it. Replayed
 * against {@link makeLoadUserApp} with `setError` removed, the err reaches no
 * `.err` reducer and `error` keeps its default.
 */
const failedLoadEpisode: EpisodeLogEntry = {
  id: "ep_fail",
  trigger: { kind: "ui.click", target: "LoadBtn" },
  status: "completed",
  steps: [
    { kind: "reducer", name: "start", "slot-diffs": [], emits: ["loadUser"] },
    { kind: "effect-end", name: "loadUser", result: "err", value: "offline" },
    {
      kind: "reducer",
      name: "setError",
      "slot-diffs": [{ name: "error", before: null, after: "offline" }],
      emits: [],
    },
  ],
};

function makeDroppingLoadUserApp(): ReplayableApp {
  const app = makeLoadUserApp();
  app.reducers = app.reducers.filter((r) => r.name !== "setError");
  return app;
}

describe("_stdlibTest.runEpisodeTest reports the failure behind a slot divergence", () => {
  it.each([
    ["a record", { count: 1 }],
    ["from-log", "from-log" as const],
  ])("reports a replay panic as the panic when `slots-equal` is %s", (_, slotsEqual) => {
    const result = _stdlibTest.runEpisodeTest({
      name: "panic-and-slots",
      app: makePanickingCounterApp(),
      episodes: [incEpisode(1)],
      mocks: {},
      expect: { slotsEqual, noPanics: true },
    });
    expect(result).toEqual({
      name: "panic-and-slots",
      pass: false,
      expected: "no panics",
      actual: "ep_1: kaboom",
      diffAt: "panics",
    });
  });

  it.each([
    ["a record", { error: "offline" }],
    ["from-log", "from-log" as const],
  ])("reports a dropped err as the error when `slots-equal` is %s", (_, slotsEqual) => {
    const result = _stdlibTest.runEpisodeTest({
      name: "dropped-err-and-slots",
      app: makeDroppingLoadUserApp(),
      episodes: [failedLoadEpisode],
      mocks: { loadUser: { policy: "from-log" } },
      expect: { slotsEqual, noErrors: true },
    });
    expect(result).toEqual({
      name: "dropped-err-and-slots",
      pass: false,
      expected: "no unhandled effect errors",
      actual: "loadUser",
      diffAt: "errors",
    });
  });

  it("reports a panic ahead of a dropped err when `expect` names both", () => {
    const app = makeDroppingLoadUserApp();
    const setUser = app.reducers.find((r) => r.name === "setUser")!;
    setUser.apply = () => {
      throw new Error("kaboom");
    };
    const loaded: EpisodeLogEntry = {
      id: "ep_ok",
      trigger: { kind: "ui.click", target: "LoadBtn" },
      status: "completed",
      steps: [
        { kind: "reducer", name: "start", "slot-diffs": [], emits: ["loadUser"] },
        { kind: "effect-end", name: "loadUser", result: "ok", value: { id: 1 } },
        {
          kind: "reducer",
          name: "setUser",
          "slot-diffs": [{ name: "user", before: null, after: { id: 1 } }],
          emits: [],
        },
      ],
    };
    const result = _stdlibTest.runEpisodeTest({
      name: "panic-and-err",
      app,
      episodes: [failedLoadEpisode, loaded],
      mocks: { loadUser: { policy: "from-log" } },
      expect: { slotsEqual: "from-log", noPanics: true, noErrors: true },
    });
    expect(result).toEqual({
      name: "panic-and-err",
      pass: false,
      expected: "no panics",
      actual: "ep_ok: kaboom",
      diffAt: "panics",
    });
  });

  it("reports a divergence with no panic and no dropped err at the slot", () => {
    const app = makeCounterApp();
    app.reducers[0]!.apply = (live) => ({ slots: { count: live.count as number }, emits: [] });
    const result = _stdlibTest.runEpisodeTest({
      name: "divergence-only",
      app,
      episodes: [incEpisode(1), incEpisode(2)],
      mocks: {},
      expect: { slotsEqual: "from-log", noPanics: true, noErrors: true },
    });
    expect(result.diffAt).toBe("slots.count");
    expect(result.leaf).toEqual({ expected: 2, actual: 0 });
  });

  it.each([
    ["`no-panics` is not set", {}],
    ["`no-panics` is false", { noPanics: false }],
  ])("leaves a panic unreported when %s", (_, flags) => {
    const diverging = _stdlibTest.runEpisodeTest({
      name: "panic-unasserted",
      app: makePanickingCounterApp(),
      episodes: [incEpisode(1)],
      mocks: {},
      expect: { slotsEqual: { count: 1 }, ...flags },
    });
    expect(diverging.diffAt).toBe("slots.count");
    expect(diverging.leaf).toEqual({ expected: 1, actual: 0 });
    const matching = _stdlibTest.runEpisodeTest({
      name: "panic-unasserted",
      app: makePanickingCounterApp(),
      episodes: [incEpisode(1)],
      mocks: {},
      expect: { slotsEqual: { count: 0 }, ...flags },
    });
    expect(matching).toEqual({ name: "panic-unasserted", pass: true });
  });

  it.each([
    ["`no-errors` is not set", {}],
    ["`no-errors` is false", { noErrors: false }],
  ])("leaves a dropped err unreported when %s", (_, flags) => {
    const diverging = _stdlibTest.runEpisodeTest({
      name: "err-unasserted",
      app: makeDroppingLoadUserApp(),
      episodes: [failedLoadEpisode],
      mocks: { loadUser: { policy: "from-log" } },
      expect: { slotsEqual: { error: "offline" }, ...flags },
    });
    expect(diverging.diffAt).toBe("slots.error");
    expect(diverging.leaf).toEqual({ expected: "offline", actual: null });
    const matching = _stdlibTest.runEpisodeTest({
      name: "err-unasserted",
      app: makeDroppingLoadUserApp(),
      episodes: [failedLoadEpisode],
      mocks: { loadUser: { policy: "from-log" } },
      expect: { slotsEqual: { error: null }, ...flags },
    });
    expect(matching).toEqual({ name: "err-unasserted", pass: true });
  });
});

describe("an episode-test's `slots-equal` report", () => {
  it("writes a Bytes as its base64 text and a non-finite Float as .show writes it", () => {
    const app = replayableApp({
      slots: { blob: { value: bytes(168) }, ratio: { value: 0 } },
      reducers: [
        {
          name: "load",
          event: { kind: "ui", ev: "click" },
          apply: () => ({
            slots: { blob: bytes(1, 2), ratio: Number.NEGATIVE_INFINITY },
            emits: [],
          }),
        },
      ],
    });
    const result = _stdlibTest.runEpisodeTest({
      name: "bytes-and-infinity",
      app,
      episodes: [
        {
          id: "ep_load",
          trigger: { kind: "ui.click", target: "LoadBtn" },
          status: "completed",
          steps: [{ kind: "reducer", name: "load", "slot-diffs": [], emits: [] }],
        },
      ],
      mocks: {},
      expect: { slotsEqual: { blob: bytes(168), ratio: Number.POSITIVE_INFINITY } },
    });
    expect(result).toMatchObject({
      pass: false,
      expected: '{"blob":"qA==","ratio":Infinity}',
      diffAt: "slots.blob",
    });
    // `actual` is every live slot, the route the replay mounted included.
    expect(result.actual).toMatch(/^\{"blob":"AQI=","ratio":-Infinity,/);
  });
});

describe("a `volatile` slot under `slots-equal`", () => {
  /** The counter whose `inc` also writes `lastClick`, declared `volatile` when `volatile` is true. */
  function makeLastClickApp(volatile: boolean): ReplayableApp {
    return replayableApp({
      slots: { count: { value: 0 }, lastClick: { value: "", volatile } },
      reducers: [
        {
          name: "inc",
          event: { kind: "ui", ev: "click" },
          apply: (live) => ({
            slots: { count: (live.count as number) + 1, lastClick: "clicked" },
            emits: [],
          }),
        },
      ],
    });
  }

  const recorded = recordDispatch(makeLastClickApp(true), "inc");

  /** A log of one `inc` that wrote `count` and the slot `diff` names. */
  function incLog(diff: { name: string; before: unknown; after: unknown }): EpisodeLogEntry[] {
    return [
      {
        ...incEpisode(1),
        steps: [
          {
            kind: "reducer",
            name: "inc",
            "slot-diffs": [{ name: "count", before: 0, after: 1 }, diff],
            emits: [],
          },
        ],
      },
    ];
  }

  /** A log recorded before `lastClick` was volatile, from an `inc` that wrote another value. */
  const recordedBeforeVolatile = incLog({ name: "lastClick", before: "", after: "tapped" });

  function lastClickTest(
    volatile: boolean,
    slotsEqual: "from-log" | Record<string, unknown>,
    episodes = recorded,
  ): TestResult {
    return _stdlibTest.runEpisodeTest({
      name: "last-click",
      app: makeLastClickApp(volatile),
      episodes,
      mocks: {},
      expect: { slotsEqual, noPanics: true },
    });
  }

  it("is left out of the log the program records", () => {
    const diffs = recorded.flatMap((ep) =>
      ep.steps.flatMap((s) => (s.kind === "reducer" ? (s["slot-diffs"] ?? []) : [])),
    );
    expect(diffs).toEqual([{ name: "count", before: 0, after: 1 }]);
  });

  it.each([
    ["`from-log`, over the program that recorded the log", true, "from-log" as const],
    ["a record naming the slot at the value replay writes", true, { lastClick: "clicked" }],
  ])("passes when `slots-equal` is %s", (_, volatile, slotsEqual) => {
    expect(lastClickTest(volatile, slotsEqual)).toEqual({ name: "last-click", pass: true });
  });

  it("leaves the slot out of `from-log` even when an older log recorded a write to it", () => {
    expect(lastClickTest(true, "from-log", recordedBeforeVolatile)).toEqual({
      name: "last-click",
      pass: true,
    });
    expect(lastClickTest(false, "from-log", recordedBeforeVolatile).leaf).toEqual({
      expected: "tapped",
      actual: "clicked",
    });
  });

  it("still compares a slot an older log wrote that the program no longer declares", () => {
    const result = lastClickTest(
      true,
      "from-log",
      incLog({ name: "dropped", before: "", after: "kept" }),
    );
    expect(result.pass).toBe(false);
    expect(result.diffAt).toBe("slots.dropped");
    expect(result.leaf).toEqual({ expected: "kept", actual: undefined });
  });

  it.each([
    [
      "`from-log`, once the slot is not volatile and the log never wrote it",
      false,
      "from-log" as const,
    ],
    ["a record naming the slot at another value", true, { lastClick: "" }],
  ])("fails at the slot when `slots-equal` is %s", (_, volatile, slotsEqual) => {
    const result = lastClickTest(volatile, slotsEqual);
    expect(result.pass).toBe(false);
    expect(result.diffAt).toBe("slots.lastClick");
    expect(result.leaf).toEqual({ expected: "", actual: "clicked" });
  });
});

describe("an episode whose entry reducer is not in the program", () => {
  /**
   * The counter with `inc` renamed to `to`, and no `dec`: `dec` is 2 edits from `inc`, close
   * enough to add `— did you mean "dec"?` to every message below.
   */
  function renamedApp(to: string): ReplayableApp {
    return replayableApp({
      slots: { count: { value: 0 } },
      reducers: [
        {
          name: to,
          event: { kind: "ui", ev: "click" },
          apply: (live) => ({ slots: { count: (live.count as number) + 1 }, emits: [] }),
        },
      ],
    });
  }

  const crashedEpisode: EpisodeLogEntry = {
    id: "ep_crash",
    trigger: { kind: "ui.click", target: "IncBtn" },
    status: "panic",
    steps: [{ kind: "panic", name: "inc", message: "boom", category: "reducer" }],
  };

  const failed = failedOnEpisodes("every episode replayed");

  /** The `episode-start` events a replay of `episodes` against `app` emits. */
  function startsOf(
    app: ReplayableApp,
    episodes: EpisodeLogEntry[],
  ): { starts: ReplayEvent[]; report: ReplayReport } {
    const starts: ReplayEvent[] = [];
    const report = replayInto(app, episodes, (ev) => {
      if (ev.kind === "episode-start") starts.push(ev);
      return "continue";
    });
    return { starts, report };
  }

  it.each([
    ["no-panics + no-errors", { noPanics: true, noErrors: true }],
    ["nothing", {}],
    ["slots-equal the unchanged slots", { slotsEqual: { count: 0 } }],
    ["slots-equal: from-log", { slotsEqual: "from-log" as const, noPanics: true }],
  ])("fails an episode-test naming the reducer, whatever expect names (%s)", (_, ex) => {
    const result = episodeTest(renamedApp("bump"), [incEpisode(1)], ex);
    expect(result).toEqual(failed('ep_1: no reducer named "inc"'));
  });

  it("fails an episode-test for an episode whose recorded panic names the reducer", () => {
    const result = episodeTest(renamedApp("bump"), [crashedEpisode], { noPanics: true });
    expect(result).toEqual(failed('ep_crash: no reducer named "inc"'));
  });

  it("fails it for the missing reducer ahead of a panic in another episode", () => {
    const app = replayableApp({
      slots: { count: { value: 0 } },
      reducers: [
        {
          name: "bump",
          event: { kind: "ui", ev: "click" },
          apply: () => {
            throw new Error("kaboom");
          },
        },
      ],
    });
    const bumped: EpisodeLogEntry = {
      ...incEpisode(1),
      id: "ep_bump",
      steps: [{ kind: "reducer", name: "bump", "slot-diffs": [], emits: [] }],
    };
    const result = episodeTest(app, [incEpisode(1), bumped], { noPanics: true });
    expect(result).toEqual(failed('ep_1: no reducer named "inc"'));
    expect(replayInto(app, [incEpisode(1), bumped]).panics.map((p) => p.episodeId)).toEqual([
      "ep_bump",
    ]);
  });

  it("names each such episode, and still replays the others", () => {
    const app = renamedApp("bump");
    const bumped: EpisodeLogEntry = {
      ...incEpisode(1),
      id: "ep_bump",
      steps: [{ kind: "reducer", name: "bump", "slot-diffs": [], emits: [] }],
    };
    const result = episodeTest(app, [incEpisode(1), bumped, crashedEpisode], {});
    expect(result).toEqual(
      failed('ep_1: no reducer named "inc"; ep_crash: no reducer named "inc"'),
    );
    expect(app.live.count).toBe(1);
    expect(replayInto(app, [incEpisode(1), bumped, crashedEpisode]).replayed).toBe(1);
  });

  it("reports the episode on its start event and in the replay report", () => {
    const { starts, report } = startsOf(renamedApp("bump"), [incEpisode(1)]);
    const missing = { reducer: "inc", message: 'no reducer named "inc"' };
    expect(starts).toEqual([
      {
        kind: "episode-start",
        episodeId: "ep_1",
        trigger: incEpisode(1).trigger,
        entryReducerMissing: missing,
      },
    ]);
    expect(report.entryReducersMissing).toEqual([{ episodeId: "ep_1", ...missing }]);
    expect(report.finalSlots).toEqual({ count: 0 });
    expect(report.replayed).toBe(0);
  });

  it("says it in the words a `{dispatch}` step naming no reducer does", () => {
    const report = replayInto(renamedApp("incr"), [incEpisode(1)]);
    const message = dispatchFault("inc", {}, [{ name: "incr", id: null }]);
    expect(message).toBe('no reducer named "inc" — did you mean "incr"?');
    expect(report.entryReducersMissing).toEqual([{ episodeId: "ep_1", reducer: "inc", message }]);
  });

  it("names every reducer tied at the closest distance, as a `{dispatch}` step does", () => {
    const app = replayableApp({
      slots: { count: { value: 0 } },
      reducers: ["incb", "inca"].map((name) => ({
        name,
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: {}, emits: [] }),
      })),
    });
    const message = 'no reducer named "inc" — did you mean "inca" or "incb"?';
    expect(replayInto(app, [incEpisode(1)]).entryReducersMissing).toEqual([
      { episodeId: "ep_1", reducer: "inc", message },
    ]);
  });

  it("reports a renamed `.ok` entry reducer of a bootstrap as not replayed, not as missing its result", () => {
    const renamed = bootstrap("ep_boot", [
      { kind: "effect-start", name: "loadUser", args: [{ id: 1 }] },
      { kind: "effect-end", name: "loadUser", result: "ok", value: { id: 1 } },
      {
        kind: "reducer",
        name: "userLoaded",
        "slot-diffs": [{ name: "user", before: null, after: { id: 1 } }],
        emits: [],
      },
    ]);
    const { starts, report } = startsOf(makeLoadUserApp(), [renamed]);
    expect(starts).toStrictEqual([
      {
        kind: "episode-start",
        episodeId: "ep_boot",
        trigger: renamed.trigger,
        entryReducerMissing: { reducer: "userLoaded", message: 'no reducer named "userLoaded"' },
      },
    ]);
    expect(report.entryResultsMissing).toEqual([]);
  });

  it("reports an entry `reducer` step with no name, rather than throwing or replaying it clean", () => {
    // A hand-edited log: nothing checks a log line's shape before replay reads it.
    const episodes = [
      '{"id":"ep_anon","trigger":{"kind":"ui.click","target":"IncBtn"},"status":"completed","steps":[{"kind":"reducer","slot-diffs":[],"emits":[]}]}',
      '{"id":"ep_boot","trigger":{"kind":"ssr.hydrate","target":"/"},"status":"completed","steps":[{"kind":"effect-start","name":"ping"},{"kind":"effect-end","name":"ping","result":"ok","value":null},{"kind":"reducer","name":7,"slot-diffs":[],"emits":[]}]}',
    ].map((line) => JSON.parse(line) as EpisodeLogEntry);
    expect(episodeTest(renamedApp("bump"), episodes, { noPanics: true })).toEqual(
      failed("ep_anon: reducer step 1 has no name; ep_boot: reducer step 3 has no name"),
    );
    expect(startsOf(renamedApp("bump"), episodes).report.entryReducersMissing).toStrictEqual([
      { episodeId: "ep_anon", message: "reducer step 1 has no name" },
      { episodeId: "ep_boot", message: "reducer step 3 has no name" },
    ]);
  });

  it("reports an episode with no entry step whose trigger is not an `ssr.hydrate` bootstrap", () => {
    // The live runtime opens every other episode at a reducer and records it, so a log without
    // one was trimmed or edited: a crash logged as a `panic` with no `name`, or no steps at all.
    const trimmed = (id: string, steps: EpisodeLogEntry["steps"]): EpisodeLogEntry => ({
      id,
      trigger: { kind: "ui.click", target: "IncBtn" },
      status: "completed",
      steps,
    });
    const episodes = [
      trimmed("ep_empty", []),
      trimmed("ep_crash", [{ kind: "panic", message: "boom", location: 'reducer "inc"' }]),
    ];
    const app = renamedApp("inc");
    expect(episodeTest(app, episodes, { noPanics: true })).toEqual(
      failed("ep_empty: no reducer step; ep_crash: no reducer step"),
    );
    expect(app.live.count).toBe(0);
  });

  const noEntryReducer: [string, EpisodeLogEntry["steps"]][] = [
    [
      "an `app.init` result no reducer handles",
      [
        { kind: "effect-start", name: "ping", args: null },
        { kind: "effect-end", name: "ping", result: "ok", value: null },
      ],
    ],
    [
      "a capability refusal, whose `panic` step names no reducer",
      [
        {
          kind: "panic",
          message: 'capability "http" is not declared in app.caps',
          location: 'effect "ping"',
          category: "capability",
        },
      ],
    ],
  ];

  it.each(
    noEntryReducer,
  )("replays a bootstrap with no entry reducer at all as clean (%s)", (_, steps) => {
    const app = renamedApp("bump");
    expect(
      episodeTest(app, [bootstrap("ep_boot", steps)], { noPanics: true, noErrors: true }),
    ).toEqual({ name: TEST, pass: true });
    expect(app.live.count).toBe(0);
  });
});

describe("an episode-test over a log with no episodes", () => {
  it.each([
    [
      "slots-equal: from-log + no-panics + no-errors",
      { slotsEqual: "from-log" as const, noPanics: true, noErrors: true },
    ],
    ["slots-equal the initial slots", { slotsEqual: { count: 0 } }],
    ["slots-equal a value no replay of nothing reaches", { slotsEqual: { count: 1 } }],
    ["no-panics", { noPanics: true }],
    ["nothing", {}],
  ])("fails, whatever expect names (%s)", (_, ex) => {
    const result = _stdlibTest.runEpisodeTest({
      name: "replay-empty-log",
      app: makeCounterApp(),
      episodes: [],
      mocks: {},
      expect: ex,
    });
    expect(result).toEqual({
      name: "replay-empty-log",
      pass: false,
      expected: "at least one episode in the log",
      actual: "the log holds no episodes, so nothing was replayed",
      diffAt: "load",
    });
  });

  it("passes over a log of one episode that replays to the slots it recorded", () => {
    const result = _stdlibTest.runEpisodeTest({
      name: "replay-one",
      app: makeCounterApp(),
      episodes: [incEpisode(1)],
      mocks: {},
      expect: { slotsEqual: "from-log", noPanics: true, noErrors: true },
    });
    expect(result).toEqual({ name: "replay-one", pass: true });
  });
});

describe("an episode-test over a log that lacks its entry reducer's result", () => {
  const failed = failedOnEpisodes("a recorded result for every entry reducer");
  const loaded: EpisodeLogEntry["steps"] = [
    { kind: "effect-start", name: "loadUser", args: [{ id: 1 }] },
    { kind: "effect-end", name: "loadUser", result: "ok", value: { id: 1 } },
  ];
  /** The step of `setUser`, the `loadUser.ok` reducer, as the SSR pass records it. */
  const setUser: EpisodeLogEntry["steps"][number] = {
    kind: "reducer",
    name: "setUser",
    "slot-diffs": [{ name: "user", before: null, after: { id: 1 } }],
    emits: [],
  };
  /** A bootstrap whose entry is `setUser`, after `steps`. */
  const userBootstrap = (id: string, steps: EpisodeLogEntry["steps"] = []): EpisodeLogEntry =>
    bootstrap(id, [...steps, setUser]);

  it.each([
    ["no-panics + no-errors", { noPanics: true, noErrors: true }],
    ["nothing", {}],
    ["slots-equal the initial slots", { slotsEqual: { user: null, error: null } }],
    ["slots-equal: from-log", { slotsEqual: "from-log" as const, noPanics: true }],
  ])("fails naming the episode and the reducer, whatever expect names (%s)", (_, ex) => {
    expect(episodeTest(makeLoadUserApp(), [userBootstrap("ep_boot")], ex)).toEqual(
      failed("ep_boot: no recorded result for setUser"),
    );
  });

  it.each<[string, EpisodeLogEntry["steps"], string]>([
    [
      "an `err` recorded for an `.ok` entry",
      [
        { kind: "effect-start", name: "loadUser", args: [{ id: 1 }] },
        { kind: "effect-end", name: "loadUser", result: "err", value: "offline" },
        setUser,
      ],
      "setUser",
    ],
    ["a result recorded after the entry step only", [setUser, ...loaded], "setUser"],
    [
      "no result for an `.err` entry",
      [{ kind: "reducer", name: "setError", "slot-diffs": [], emits: [] }],
      "setError",
    ],
  ])("fails for %s", (_, steps, reducer) => {
    expect(episodeTest(makeLoadUserApp(), [bootstrap("ep_boot", steps)], {})).toEqual(
      failed(`ep_boot: no recorded result for ${reducer}`),
    );
  });

  /** {@link makeLoadUserApp} whose `setUser` reads into `$1`, so it throws with no `$1`. */
  function makeReadingLoadUserApp(): ReplayableApp {
    const app = makeLoadUserApp();
    app.reducers = app.reducers.map((r) =>
      r.name === "setUser"
        ? {
            ...r,
            apply: (_live, payload) => ({
              slots: { user: (payload.$1 as { id: number }).id },
              emits: [],
            }),
          }
        : r,
    );
    return app;
  }

  /**
   * {@link makeLoadUserApp} whose `setUser` also saves the user, through a `saveUser` whose `err`
   * reaches no reducer.
   */
  function makeSavingLoadUserApp(): ReplayableApp {
    const app = makeLoadUserApp();
    app.effects = {
      ...app.effects,
      saveUser: { name: "saveUser", cap: "", invoke: async () => ({ kind: "ok", value: null }) },
    };
    app.reducers = app.reducers.map((r) =>
      r.name === "setUser"
        ? {
            ...r,
            apply: (_live, payload) => ({
              slots: { user: payload.$1 },
              emits: [{ effect: "saveUser", args: [payload.$1] }],
            }),
          }
        : r,
    );
    return app;
  }

  const saveFails: Record<string, EpisodeMockPolicy> = {
    saveUser: { policy: "fixed", outcome: "err", value: "offline" },
  };

  it.each<
    [
      string,
      () => ReplayableApp,
      Record<string, EpisodeMockPolicy>,
      EpisodeExpect,
      (r: ReplayReport) => unknown[],
    ]
  >([
    [
      "no-panics, over the panic the reducer raises for want of `$1`",
      makeReadingLoadUserApp,
      {},
      { noPanics: true },
      (r) => r.panics,
    ],
    [
      "no-errors, over the err the reducer's emit leaves unhandled",
      makeSavingLoadUserApp,
      saveFails,
      { noErrors: true },
      (r) => r.unhandledErrors,
    ],
  ])("reports the missing result ahead of %s", (_, makeApp, mocks, ex, raised) => {
    const episodes = [userBootstrap("ep_boot")];
    expect(episodeTest(makeApp(), episodes, ex, mocks)).toEqual(
      failed("ep_boot: no recorded result for setUser"),
    );
    expect(raised(replayInto(makeApp(), episodes, undefined, mocks))).not.toEqual([]);
  });

  it("names each such episode, and passes over none that the log gave its result", () => {
    const episodes = [userBootstrap("ep_a"), userBootstrap("ep_ok", loaded), userBootstrap("ep_b")];
    expect(episodeTest(makeLoadUserApp(), episodes, { noPanics: true })).toEqual(
      failed("ep_a: no recorded result for setUser; ep_b: no recorded result for setUser"),
    );
  });

  it("reports an episode that was not replayed ahead of one that ran on no result", () => {
    const renamed: EpisodeLogEntry = { ...incEpisode(1), id: "ep_renamed" };
    expect(episodeTest(makeLoadUserApp(), [userBootstrap("ep_boot"), renamed], {})).toEqual(
      failedOnEpisodes("every episode replayed")('ep_renamed: no reducer named "inc"'),
    );
  });

  it("passes once the log carries the result the entry reducer ran on", () => {
    const ex = { slotsEqual: "from-log" as const, noPanics: true, noErrors: true };
    expect(episodeTest(makeLoadUserApp(), [userBootstrap("ep_boot", loaded)], ex)).toEqual({
      name: TEST,
      pass: true,
    });
  });
});

describe("an episode-test over a bootstrap whose status handler ran on a failure the program no longer routes there", () => {
  // `track` is not flagged `httpError`, so its 401 now reaches no reducer `app.http` names.
  const app = (): ReplayableApp =>
    replayableApp({
      slots: { session: { value: "guest" } },
      effects: {
        track: { name: "track", cap: "", invoke: async () => ({ kind: "ok", value: null }) },
      },
      http: { on401: "signedOut" },
      reducers: [
        {
          name: "signedOut",
          event: { kind: "lifecycle", name: "app.http-401" },
          apply: () => ({ slots: { session: "anon" }, emits: [] }),
        },
      ],
    });
  const steps: EpisodeLogEntry["steps"] = [
    { kind: "effect-start", name: "track" },
    { kind: "effect-end", name: "track", result: "err", value: { status: 401, message: "x" } },
    { kind: "reducer", name: "signedOut", "slot-diffs": [], emits: [] },
  ];

  it("fails naming the episode, the effect and the reducer, whatever expect names", () => {
    const everything = { slotsEqual: "from-log" as const, noPanics: true, noErrors: true };
    for (const ex of [everything, {}]) {
      expect(episodeTest(app(), [bootstrap("ep_boot", steps)], ex)).toEqual(
        failedOnEpisodes("every recorded result routed as it was recorded")(
          "ep_boot: recorded result of track is no longer routed to signedOut",
        ),
      );
    }
  });
});

describe("an episode-test over a bootstrap whose `app.init` results replay cannot all hand over", () => {
  const started: EpisodeLogEntry["steps"][number] = {
    kind: "effect-start",
    name: "loadUser",
    args: { id: 1 },
  };
  const loaded = (id: number): EpisodeLogEntry["steps"][number] => ({
    kind: "effect-end",
    name: "loadUser",
    result: "ok",
    value: { id },
  });
  const setUser: EpisodeLogEntry["steps"][number] = {
    kind: "reducer",
    name: "setUser",
    "slot-diffs": [],
    emits: [],
  };

  it.each<[string, EpisodeLogEntry["steps"], string, string]>([
    [
      "an emit the log recorded no result for",
      [started],
      "a recorded result for every app.init emit",
      "ep_boot: no recorded result for app.init loadUser",
    ],
    [
      "a result handed to no reducer, as the entry's result has no `effect-start`",
      [started, loaded(1), loaded(2), setUser],
      "every app.init result replayed",
      "ep_boot: loadUser.ok not replayed",
    ],
  ])("fails naming the episode and the emit, whatever expect names (%s)", (_, steps, expected, actual) => {
    const everything = { slotsEqual: "from-log" as const, noPanics: true, noErrors: true };
    for (const ex of [everything, {}]) {
      expect(episodeTest(makeLoadUserApp(), [bootstrap("ep_boot", steps)], ex)).toEqual(
        failedOnEpisodes(expected)(actual),
      );
    }
  });

  it("reports an entry reducer's missing result ahead of them", () => {
    expect(episodeTest(makeLoadUserApp(), [bootstrap("ep_boot", [started, setUser])], {})).toEqual(
      failedOnEpisodes("a recorded result for every entry reducer")(
        "ep_boot: no recorded result for setUser",
      ),
    );
  });
});

describe("a `from-log` mock with no recorded result left", () => {
  /** A click on `start`, which emits `loadUser`, with the steps the log recorded after it. */
  const started = (id: string, after: EpisodeLogEntry["steps"] = []): EpisodeLogEntry => ({
    id,
    trigger: { kind: "ui.click", target: "Go" },
    status: "completed",
    steps: [{ kind: "reducer", name: "start", "slot-diffs": [], emits: ["loadUser"] }, ...after],
  });
  const loaded: EpisodeLogEntry["steps"] = [
    { kind: "effect-start", name: "loadUser", args: { id: 1 } },
    { kind: "effect-end", name: "loadUser", result: "ok", value: { id: 1 } },
    {
      kind: "reducer",
      name: "setUser",
      "slot-diffs": [{ name: "user", before: null, after: { id: 1 } }],
      emits: [],
    },
  ];
  /** The click whose log kept the write of `setUser` and lost the result it ran on. */
  const trimmed = (id: string): EpisodeLogEntry => started(id, loaded.slice(2));
  const fromLog: Record<string, EpisodeMockPolicy> = { loadUser: { policy: "from-log" } };

  /** Where each `loadUser` result came from, and the report, over a replay of `episodes`. */
  function sourcesOf(
    app: ReplayableApp,
    episodes: EpisodeLogEntry[],
    mocks: Record<string, EpisodeMockPolicy>,
  ): { sources: string[]; report: ReplayReport } {
    const sources: string[] = [];
    const noteSource = (ev: ReplayEvent): "continue" => {
      if (ev.kind === "effect-end") sources.push(`${ev.episodeId}: ${ev.source}`);
      return "continue";
    };
    return { sources, report: replayInto(app, episodes, noteSource, mocks) };
  }

  it("ends the emit as `missing`, not `ignored`, and lists it in the report", () => {
    const { sources, report } = sourcesOf(makeLoadUserApp(), [started("ep_go")], fromLog);
    expect(sources).toEqual(["ep_go: missing"]);
    expect(report.fromLogResultsMissing).toEqual([{ episodeId: "ep_go", effect: "loadUser" }]);
    expect(report.finalSlots).toEqual({ user: null, error: null });
  });

  it.each<[string, Record<string, EpisodeMockPolicy>]>([
    ["`ignore`", { loadUser: { policy: "ignore" } }],
    ["no mock", {}],
  ])("leaves an emit under %s `ignored`, and the report empty", (_, mocks) => {
    const { sources, report } = sourcesOf(makeLoadUserApp(), [started("ep_go")], mocks);
    expect(sources).toEqual(["ep_go: ignored"]);
    expect(report.fromLogResultsMissing).toEqual([]);
  });

  it("names only the emits the log ran out for, in each episode, and the test names each", () => {
    // `start` now emits `loadUser` twice; the log recorded it once.
    const app = makeLoadUserApp(2);
    const episodes = [started("ep_a", loaded), started("ep_b")];
    const { sources, report } = sourcesOf(app, episodes, fromLog);
    expect(sources).toEqual(["ep_a: from-log", "ep_a: missing", "ep_b: missing", "ep_b: missing"]);
    expect(report.fromLogResultsMissing).toEqual([
      { episodeId: "ep_a", effect: "loadUser" },
      { episodeId: "ep_b", effect: "loadUser" },
      { episodeId: "ep_b", effect: "loadUser" },
    ]);
    expect(episodeTest(app, episodes, {}, fromLog)).toMatchObject({
      actual: [
        "ep_a: no recorded result left for loadUser",
        "ep_b: no recorded result left for loadUser",
        "ep_b: no recorded result left for loadUser",
      ].join("; "),
    });
  });

  /** `start` emits each of `first`, and `setUser`, on `loadUser`'s result, each of `then`. */
  const userAndPosts = (first: string[], then: string[] = []): ReplayableApp => {
    const emitting = (names: string[]) => names.map((effect) => ({ effect, args: [{ id: 1 }] }));
    const effect = (name: string): EffectSpec => ({
      name,
      cap: "",
      invoke: async () => ({ kind: "ok", value: null }),
    });
    return replayableApp({
      slots: { user: { value: null as unknown }, posts: { value: null as unknown } },
      effects: { loadUser: effect("loadUser"), loadPosts: effect("loadPosts") },
      reducers: [
        {
          name: "start",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: {}, emits: emitting(first) }),
        },
        {
          name: "setUser",
          event: { kind: "effect", effect: "loadUser", outcome: "ok" },
          apply: (_live, payload) => ({ slots: { user: payload.$1 }, emits: emitting(then) }),
        },
        {
          name: "setPosts",
          event: { kind: "effect", effect: "loadPosts", outcome: "ok" },
          apply: (_live, payload) => ({ slots: { posts: payload.$1 }, emits: [] }),
        },
      ],
    });
  };

  it.each([
    ["a chained `.ok` reducer", userAndPosts(["loadUser"], ["loadPosts"])],
    [
      "the reducer that emits the one the log answers, ahead of it",
      userAndPosts(["loadPosts", "loadUser"]),
    ],
  ])("names only the effect the log has no result for, when %s emits it", (_, app) => {
    const mocks: Record<string, EpisodeMockPolicy> = {
      loadUser: { policy: "from-log" },
      loadPosts: { policy: "from-log" },
    };
    const report = replayInto(app, [started("ep_go", loaded)], undefined, mocks);
    expect(report.fromLogResultsMissing).toEqual([{ episodeId: "ep_go", effect: "loadPosts" }]);
    expect(report.finalSlots).toEqual({ user: { id: 1 }, posts: null });
  });

  it.each([
    ["no-panics + no-errors", { noPanics: true, noErrors: true }],
    ["nothing", {}],
    ["slots-equal the initial slots", { slotsEqual: { user: null, error: null } }],
    ["slots-equal: from-log", { slotsEqual: "from-log" as const, noPanics: true }],
  ])("fails an episode-test naming the episode and the effect, whatever expect names (%s)", (_, ex) => {
    expect(episodeTest(makeLoadUserApp(), [trimmed("ep_go")], ex, fromLog)).toEqual({
      name: TEST,
      pass: false,
      expected: "a recorded result for every emit a from-log mock answers",
      actual: "ep_go: no recorded result left for loadUser",
      diffAt: "mocks",
    });
  });

  it("reports an entry reducer's missing result ahead of it", () => {
    const boot = bootstrap("ep_boot", [
      { kind: "reducer", name: "setUser", "slot-diffs": [], emits: [] },
    ]);
    expect(episodeTest(makeLoadUserApp(), [started("ep_go"), boot], {}, fromLog)).toMatchObject({
      pass: false,
      actual: "ep_boot: no recorded result for setUser",
    });
  });

  it.each<[string, EpisodeLogEntry[], Record<string, EpisodeMockPolicy>]>([
    ["the log carries the result", [started("ep_go", loaded)], fromLog],
    ["the mock is `ignore`", [started("ep_go")], { loadUser: { policy: "ignore" } }],
  ])("passes an episode-test when %s", (_, episodes, mocks) => {
    const ex = { slotsEqual: "from-log" as const, noPanics: true, noErrors: true };
    expect(episodeTest(makeLoadUserApp(), episodes, ex, mocks)).toEqual({ name: TEST, pass: true });
  });
});

describe("an emit the recorded run's policy dropped or cancelled, under a `from-log` mock", () => {
  /**
   * Searches for what `type` is handed, under `policy`: `type` emits `search` `times` times, and
   * `found` writes the hits `search` answers with, which `invoke` gives.
   */
  const searchApp = (
    policy: EffectSpec["policy"],
    invoke: EffectSpec["invoke"] = async (input) => ({
      kind: "ok",
      value: [(input as { q: string }).q],
    }),
    times = 1,
  ): ReplayableApp =>
    replayableApp({
      slots: { q: { value: "" }, hits: { value: [] as unknown } },
      effects: { search: { name: "search", cap: "", ...(policy ? { policy } : {}), invoke } },
      reducers: [
        {
          name: "type",
          event: { kind: "ui", ev: "input" },
          apply: (_live, payload) => {
            const q = (payload.$event as { value: string }).value;
            return {
              slots: { q },
              emits: Array.from({ length: times }, () => ({ effect: "search", args: [{ q }] })),
            };
          },
        },
        {
          name: "found",
          event: { kind: "effect", effect: "search", outcome: "ok" },
          apply: (_live, payload) => ({ slots: { hits: payload.$1 }, emits: [] }),
        },
      ],
    });
  const typing =
    (...values: string[]) =>
    ({ dispatch }: LoggedMount): void => {
      for (const value of values) dispatch("type", { value });
    };
  /** What a mount of `app` logged over `drive`, torn down with its requests still running. */
  const disposedDuring = (app: ReplayableApp, drive: (m: LoggedMount) => void): Episode[] => {
    const mounted = mountLogged(app);
    drive(mounted);
    mounted.dispose();
    return mounted.logger.list();
  };
  const never = (): Promise<EffectResult> => new Promise(() => {});
  const fromLog: Record<string, EpisodeMockPolicy> = { search: { policy: "from-log" } };
  const answered = ["reducer type", "effect-start search", "effect-end search", "reducer found"];
  const cancelled = ["reducer type", "effect-start search", "effect-cancel search"];

  it.each<{
    ran: string;
    app: () => ReplayableApp;
    record: (app: ReplayableApp) => Promise<Episode[]> | Episode[];
    beats: string[][];
  }>([
    {
      ran: "a `debounce` emit a newer one replaced",
      app: () => searchApp({ kind: "debounce", ms: 5 }),
      record: (app) => recordAwaited(app, typing("a", "ab"), 2),
      beats: [cancelled, answered],
    },
    {
      ran: "a `throttle` emit inside the window",
      app: () => searchApp({ kind: "throttle", ms: 1000 }),
      record: (app) => recordAwaited(app, typing("a", "ab"), 2),
      beats: [answered, ["reducer type"]],
    },
    {
      ran: "a `throttle` emit the reducer whose emit opened the window made again",
      app: () => searchApp({ kind: "throttle", ms: 1000 }, undefined, 2),
      record: (app) => recordAwaited(app, typing("a"), 1),
      beats: [answered],
    },
    {
      ran: "a `once` emit of an input already emitted",
      app: () => searchApp({ kind: "once" }),
      record: (app) => recordAwaited(app, typing("a", "a"), 2),
      beats: [answered, ["reducer type"]],
    },
    {
      ran: "a launch the app's dispose cancelled",
      app: () => searchApp(undefined, never),
      record: (app) => disposedDuring(app, typing("a")),
      beats: [cancelled],
    },
  ])("replays $ran as the run recorded it, reporting nothing missing", async ({
    app,
    record,
    beats,
  }) => {
    const recorded = await record(app());
    expect(recordedLabels(recorded)).toEqual(beats);
    const { report, events } = replayRecorded(app(), recorded, fromLog);
    expect(replayedLabels(events)).toEqual(beats);
    expect(report.fromLogResultsMissing).toEqual([]);
    const log = JSON.parse(JSON.stringify(recorded)) as EpisodeLogEntry[];
    const ex = { slotsEqual: "from-log" as const, noPanics: true, noErrors: true };
    expect(episodeTest(app(), log, ex, fromLog)).toEqual({ name: TEST, pass: true });
  });

  it("reports an emit with no `effect-start` under a policy that drops none", () => {
    const typed: EpisodeLogEntry = {
      id: "ep_ab",
      trigger: { kind: "ui.input", target: "Q", payload: { $event: { value: "ab" } } },
      status: "completed",
      steps: [{ kind: "reducer", name: "type", "slot-diffs": [], emits: ["search"] }],
    };
    const report = replayInto(searchApp({ kind: "debounce", ms: 5 }), [typed], undefined, fromLog);
    expect(report.fromLogResultsMissing).toEqual([{ episodeId: "ep_ab", effect: "search" }]);
  });

  it.each<[string, [number, number, number]]>([
    ["each for a user of its own", [0, 1, 2]],
    ["all for one user", [1, 1, 1]],
  ])("gives an `.ok` entry reducer of a bootstrap the result past a cancelled emit, and its own emit the next, the three asked %s", (_, [
    cancelled,
    first,
    next,
  ]) => {
    // `setUser` asks for the `next` user once, on the first it is handed.
    const app = replayableApp({
      slots: { user: { value: null as unknown } },
      effects: {
        loadUser: { name: "loadUser", cap: "", invoke: async () => ({ kind: "ok", value: null }) },
      },
      reducers: [
        {
          name: "setUser",
          event: { kind: "effect", effect: "loadUser", outcome: "ok" },
          apply: (live, payload) => ({
            slots: { user: payload.$1 },
            emits: live.user === null ? [{ effect: "loadUser", args: [{ id: next }] }] : [],
          }),
        },
      ],
    });
    /** The `n`th user asked for, `id`, answered and handed to `setUser`. */
    const user = (id: number, n: number): EpisodeLogEntry["steps"] => [
      { kind: "effect-start", name: "loadUser", args: { id } },
      { kind: "effect-end", name: "loadUser", result: "ok", value: { id, n } },
      { kind: "reducer", name: "setUser", "slot-diffs": [], emits: [] },
    ];
    const boot = bootstrap("ep_boot", [
      { kind: "effect-start", name: "loadUser", args: { id: cancelled } },
      { kind: "effect-cancel", targetId: "loadUser" },
      ...user(first, 1),
      ...user(next, 2),
    ]);
    const report = replayInto(app, [boot], undefined, { loadUser: { policy: "from-log" } });
    expect(report.finalSlots).toEqual({ user: { id: next, n: 2 } });
    expect(report.fromLogResultsMissing).toEqual([]);
  });
});

describe("a `from-log` mock answers each emit with the result recorded for its input", () => {
  /**
   * `open` asks `loadUser`, under `policy`, for each key its `keys` name, `,` apart, handing it
   * `input` of the key. The nth ask is answered with that input in capitals and n. `gotUser` notes
   * each answer, after the input it was asked for unless `keyed` is false.
   */
  const usersApp = (
    policy: EffectSpec["policy"],
    { keyed = true, input = (key: string): unknown => key } = {},
  ): ReplayableApp => {
    let asked = 0;
    return replayableApp({
      slots: { names: { value: "" } },
      effects: {
        loadUser: {
          name: "loadUser",
          cap: "",
          ...(policy ? { policy } : {}),
          invoke: async (asking) => ({
            kind: "ok",
            value: `${String(asking).toUpperCase()}${++asked}`,
          }),
        },
      },
      reducers: [
        {
          name: "open",
          event: { kind: "ui", ev: "click" },
          apply: (_live, payload) => ({
            slots: {},
            emits: (payload.$event as { keys: string }).keys
              .split(",")
              .map((key) => ({ effect: "loadUser", args: [input(key)] })),
          }),
        },
        {
          name: "gotUser",
          event: { kind: "effect", effect: "loadUser", outcome: "ok" },
          apply: (live, payload) => ({
            slots: { names: `${live.names}${keyed ? `${payload.$2}=` : ""}${payload.$1};` },
            emits: [],
          }),
        },
      ],
    });
  };
  const bytes = (key: string): Uint8Array => new TextEncoder().encode(key);
  const opening =
    (...keys: string[]) =>
    ({ dispatch }: LoggedMount): void => {
      for (const k of keys) dispatch("open", { keys: k });
    };
  /** A click on `open` for `keys`, which emits `loadUser`, with the steps the log recorded after it. */
  const opened = (keys: string, after: EpisodeLogEntry["steps"]): EpisodeLogEntry => ({
    id: "ep_open",
    trigger: { kind: "ui.click", target: "Open", payload: { $event: { keys } } },
    status: "completed",
    steps: [
      {
        kind: "reducer",
        name: "open",
        "slot-diffs": [],
        emits: keys.split(",").map(() => "loadUser"),
      },
      ...after,
    ],
  });
  /** The input of each `effect-start`, per episode, as the log keeps it. */
  const recordedInputs = (episodes: readonly Episode[]): unknown[][] =>
    episodes.map((ep) => ep.steps.flatMap((s) => (s.kind === "effect-start" ? [s.args] : [])));
  /** The input of each `effect-start` replay made, per episode. */
  const replayedInputs = (events: readonly ReplayEvent[]): unknown[][] => {
    const byEpisode = new Map<string, unknown[]>();
    for (const ev of events) {
      const inputs = byEpisode.get(ev.episodeId) ?? [];
      byEpisode.set(ev.episodeId, inputs);
      if (ev.kind === "effect-start") inputs.push(...(ev.args as unknown[]));
    }
    return [...byEpisode.values()];
  };
  const fromLog: Record<string, EpisodeMockPolicy> = { loadUser: { policy: "from-log" } };

  it.each<{ ran: string; app: () => ReplayableApp; opens: string[]; inputs: unknown[][] }>([
    {
      ran: "an input `once` had had, asked for again ahead of a new one",
      app: () => usersApp({ kind: "once" }),
      opens: ["a", "a,b"],
      inputs: [["a"], ["b"]],
    },
    {
      ran: "the same, under an `.ok` reducer that does not read the input",
      app: () => usersApp({ kind: "once" }, { keyed: false }),
      opens: ["a", "a,b"],
      inputs: [["a"], ["b"]],
    },
    {
      ran: "a new input asked for ahead of one `once` had had",
      app: () => usersApp({ kind: "once" }),
      opens: ["a", "b,a"],
      inputs: [["a"], ["b"]],
    },
    {
      ran: "the same, for inputs of bytes, which the log keeps as JSON",
      app: () => usersApp({ kind: "once" }, { input: bytes }),
      opens: ["a", "a,b"],
      inputs: [[bytes("a")], [bytes("b")]],
    },
    {
      ran: "one input asked for twice under no policy",
      app: () => usersApp(undefined),
      opens: ["a,a"],
      inputs: [["a", "a"]],
    },
  ])("replays $ran as the run recorded it", async ({ app, opens, inputs }) => {
    const recorded = await recordAwaited(app(), opening(...opens), opens.length);
    expect(recordedInputs(recorded)).toEqual(inputs);
    const { report, events } = replayRecorded(app(), recorded, fromLog);
    expect(replayedInputs(events)).toEqual(inputs);
    expect(report.fromLogResultsMissing).toEqual([]);
    const ex = { slotsEqual: "from-log" as const, noPanics: true, noErrors: true };
    const unsaid = recorded.map((ep) => ({
      ...ep,
      steps: ep.steps.filter((s) => s.kind !== "effect-skip"),
    }));
    // As a log file keeps the episodes, as the logger holds them, and as an older one wrote them.
    for (const log of [
      JSON.parse(JSON.stringify(recorded)) as EpisodeLogEntry[],
      recorded,
      unsaid,
    ]) {
      expect(episodeTest(app(), log, ex, fromLog)).toEqual({ name: TEST, pass: true });
    }
  });

  it.each<[string, EpisodeLogEntry["steps"]]>([
    ["an `effect-start` with no `args`", [{ kind: "effect-start", name: "loadUser" }]],
    ["no `effect-start`", []],
  ])("answers an emit in log order from a log that kept %s", (_, start) => {
    const answered = opened("a", [
      ...start,
      { kind: "effect-end", name: "loadUser", result: "ok", value: "A1" },
    ]);
    const report = replayInto(usersApp(undefined), [answered], undefined, fromLog);
    expect(report.fromLogResultsMissing).toEqual([]);
    expect(report.finalSlots).toEqual({ names: "a=A1;" });
  });

  it("reports an emit of an input the run did not ask for under `once`, past the emits it dropped", () => {
    const answered = opened("b", [
      { kind: "effect-start", name: "loadUser", args: "a" },
      { kind: "effect-end", name: "loadUser", result: "ok", value: "A1" },
    ]);
    const report = replayInto(usersApp({ kind: "once" }), [answered], undefined, fromLog);
    expect(report.fromLogResultsMissing).toEqual([{ episodeId: "ep_open", effect: "loadUser" }]);
  });

  it("reports an emit `once` launched that the log has no outcome for, and drops the one it had had", () => {
    const events: ReplayEvent[] = [];
    const launched = opened("b,a", [{ kind: "effect-start", name: "loadUser", args: "b" }]);
    const report = replayInto(
      usersApp({ kind: "once" }),
      [launched],
      (ev) => {
        events.push(ev);
        return "continue";
      },
      fromLog,
    );
    expect(replayedInputs(events)).toEqual([["b"]]);
    expect(report.fromLogResultsMissing).toEqual([{ episodeId: "ep_open", effect: "loadUser" }]);
  });
});

describe("ReplayReport.replayed", () => {
  it("counts the episodes replay ran, stopping with the one --until-step stopped in", () => {
    const run = (untilStep?: number) =>
      replayEpisodes({
        app: makeCounterApp(),
        episodes: [incEpisode(1), incEpisode(2), incEpisode(3)],
        mocks: {},
        observer: () => "continue",
        ...(untilStep !== undefined ? { untilStep } : {}),
      }).replayed;
    expect([run(), run(1), run(3)]).toEqual([3, 1, 2]);
  });
});
