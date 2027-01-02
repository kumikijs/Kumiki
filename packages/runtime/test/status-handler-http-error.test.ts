import type { AppShape, EffectSpec, EpisodeLogEntry, ReducerSpec } from "@kumikijs/runtime";
import { _stdlib, mount, renderToString } from "@kumikijs/runtime";
import { describe, expect, it, vi } from "vitest";
import { captureConsole, firstLine } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
  recordAwaited,
  recordedLabels,
  replayableApp,
  replayInto,
  replayRecorded,
} from "./helpers/episode-apps.ts";

/** What `fetchMe`, declared to fail with an `HttpError`, fails with. */
const UNAUTHORIZED = { status: 401, message: "HTTP 401", body: { _tag: "None" } };

/** What `track`, declared to fail with a record of its own, fails with: a 401 as well. */
const LOCKED = { status: 401, message: "locked" };

/**
 * An effect on `cap` that fails with `value`; with `httpError`, flagged as codegen flags one
 * declared to fail with an `HttpError`.
 */
function failingEffect(name: string, cap: string, value: unknown, httpError: boolean): EffectSpec {
  return {
    name,
    cap,
    invoke: async () => ({ kind: "err", value }),
    ...(httpError ? { httpError: true } : {}),
  };
}

/** A reducer on `event` that appends its name to the `log` slot. */
const logging = (name: string, event: ReducerSpec["event"]): ReducerSpec => ({
  name,
  event,
  apply: (live) => ({ slots: { log: [...(live.log as string[]), name] }, emits: [] }),
});

/**
 * An app whose `app.http` names `signedOut` for a 401, where `refused` is `track`'s `.err` reducer
 * and `start` emits `effect`. With `init`, the app emits `effect` at mount as well. `probe` asks
 * `http.get` as `fetchMe` does, unflagged, and no reducer takes its failure. With `trackRouted`,
 * `track` is flagged too, as a run that routed every failure by its status treated it.
 */
function statusApp(effect: string, init = false, trackRouted = false): Partial<AppShape> {
  return {
    slots: { log: { value: [] } },
    caps: ["http.get", "telemetry.track"],
    effects: {
      fetchMe: failingEffect("fetchMe", "http.get", UNAUTHORIZED, true),
      track: failingEffect("track", "telemetry.track", LOCKED, trackRouted),
      probe: failingEffect("probe", "http.get", UNAUTHORIZED, false),
    },
    init: init ? [{ effect, args: [] }] : [],
    http: { on401: "signedOut" },
    reducers: [
      {
        name: "start",
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: {}, emits: [{ effect, args: [] }] }),
      },
      logging("refused", { kind: "effect", effect: "track", outcome: "err" }),
      logging("signedOut", { kind: "lifecycle", name: "app.http-401" }),
    ],
  };
}

const CASES: { effect: string; failure: unknown; log: string[] }[] = [
  { effect: "track", failure: LOCKED, log: ["refused"] },
  { effect: "fetchMe", failure: UNAUTHORIZED, log: ["signedOut"] },
];

describe("a failure carrying a 401 reaches the reducer `app.http` names only from an `HttpError` effect", () => {
  it.each(CASES)("on a live mount, $effect's runs $log", async ({ effect, log }) => {
    const app = replayableApp(statusApp(effect, true));
    const handle = mount(app, freshRoot());
    try {
      await vi.waitFor(() => expect(app.live.log).toEqual(log));
    } finally {
      handle.dispose();
    }
  });

  it.each(CASES)("in the SSR pass, $effect's runs $log", async ({ effect, log }) => {
    const rendered = await renderToString(replayableApp(statusApp(effect, true)), {
      providers: { "telemetry.track": async () => ({ kind: "err", value: LOCKED }) },
    });
    expect(rendered.snapshot.slots.log).toEqual(log);
  });

  it.each(CASES)("in a reducer-test, $effect's runs $log", ({ effect, failure, log }) => {
    const app = replayableApp(statusApp(effect));
    const result = _stdlib.runReducerTestFlow({
      name: "t",
      app,
      target: "start",
      el: {},
      mocks: { [effect]: { outcome: "err", value: failure } },
      expect: { kind: "state", slots: { log }, effects: [] },
    });
    expect(app.live.log).toEqual(log);
    expect(result.pass).toBe(true);
  });

  it.each(CASES)("in a replay of a recorded run, $effect's runs $log", async ({ effect, log }) => {
    const recorded = await recordAwaited(replayableApp(statusApp(effect)), ({ dispatch }) =>
      dispatch("start", {}),
    );
    const { report } = replayRecorded(replayableApp(statusApp(effect)), recorded, {
      [effect]: { policy: "from-log" },
    });
    expect(report.panics).toEqual([]);
    expect(report.finalSlots.log).toEqual(log);
  });

  it.each([
    {
      effect: "track",
      failure: LOCKED,
      unrouted: [{ episodeId: "ep_boot", effect: "track", reducer: "signedOut" }],
    },
    { effect: "fetchMe", failure: UNAUTHORIZED, unrouted: [] },
  ])("takes a bootstrap entering at that reducer to have run on $effect's failure, reporting it when it no longer routes there", ({
    effect,
    failure,
    unrouted,
  }) => {
    const bootstrap: EpisodeLogEntry = {
      id: "ep_boot",
      trigger: { kind: "ssr.hydrate", target: "/" },
      steps: [
        { kind: "effect-start", name: effect },
        { kind: "effect-end", name: effect, result: "err", value: failure },
        { kind: "reducer", name: "signedOut", "slot-diffs": [], emits: [] },
      ],
      status: "completed",
    };
    const report = replayInto(replayableApp(statusApp(effect)), [bootstrap]);
    expect(report.entryResultsMissing).toEqual([]);
    expect(report.resultsUnrouted).toEqual(unrouted);
  });
});

describe("a failure carrying a 401 of an effect not flagged `httpError`, which no `.err` reducer takes", () => {
  const unhandled = '[kumiki] effect "probe" returned an error with no .err reducer: HTTP 401';

  it("is an unhandled error on a live mount", async () => {
    const errors = captureConsole("error");
    const app = replayableApp(statusApp("probe", true));
    const handle = mount(app, freshRoot());
    try {
      await vi.waitFor(() => expect(errors.map(firstLine)).toEqual([unhandled]));
      expect(app.live.log).toEqual([]);
    } finally {
      handle.dispose();
      vi.restoreAllMocks();
    }
  });

  it("is an unhandled error in the SSR pass", async () => {
    const errors = captureConsole("error");
    try {
      const rendered = await renderToString(replayableApp(statusApp("probe", true)));
      expect(errors.map(firstLine)).toEqual([unhandled]);
      expect(rendered.snapshot.slots.log).toEqual([]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("fails a reducer-test", () => {
    const result = _stdlib.runReducerTestFlow({
      name: "t",
      app: replayableApp(statusApp("probe")),
      target: "start",
      el: {},
      mocks: { probe: { outcome: "err", value: UNAUTHORIZED } },
      expect: { kind: "state", slots: { log: [] }, effects: [] },
    });
    expect(result.pass).toBe(false);
    expect(result.actual).toBe("unhandled effect error: probe (no .err reducer)");
  });

  it("is an unhandled error in a replay of a recorded run", async () => {
    captureConsole("error");
    try {
      const recorded = await recordAwaited(replayableApp(statusApp("probe")), ({ dispatch }) =>
        dispatch("start", {}),
      );
      const { report } = replayRecorded(replayableApp(statusApp("probe")), recorded, {
        probe: { policy: "from-log" },
      });
      expect(report.unhandledErrors).toEqual([{ episodeId: recorded[0]?.id, effect: "probe" }]);
      expect(report.finalSlots.log).toEqual([]);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("a log recorded when `track`'s 401 reached the reducer `app.http` names", () => {
  /** A run of `start` emitting `track`, recorded with `track` flagged when `trackRouted`. */
  const recordTrack = (trackRouted: boolean) =>
    recordAwaited(replayableApp(statusApp("track", false, trackRouted)), ({ dispatch }) =>
      dispatch("start", {}),
    );

  it("replays `track`'s failure to `refused` alone, and reports that it no longer reaches `signedOut`", async () => {
    const recorded = await recordTrack(true);
    expect(recordedLabels(recorded)[0]?.slice(-2)).toEqual([
      "reducer refused",
      "reducer signedOut",
    ]);
    const { report, events } = replayRecorded(replayableApp(statusApp("track")), recorded, {
      track: { policy: "from-log" },
    });
    const unrouted = { effect: "track", reducer: "signedOut" };
    expect(report.finalSlots.log).toEqual(["refused"]);
    expect(events.at(-1)).toMatchObject({ kind: "episode-end", resultsUnrouted: [unrouted] });
    expect(report.resultsUnrouted).toEqual([{ episodeId: recorded[0]?.id, ...unrouted }]);
  });

  it("reports nothing for a log recorded while the failure reached `refused` alone", async () => {
    const recorded = await recordTrack(false);
    const { report } = replayRecorded(replayableApp(statusApp("track")), recorded, {
      track: { policy: "from-log" },
    });
    expect(report.finalSlots.log).toEqual(["refused"]);
    expect(report.resultsUnrouted).toEqual([]);
  });

  it.each([
    { trackRouted: false, unrouted: [] },
    { trackRouted: true, unrouted: [{ effect: "track", reducer: "signedOut" }] },
  ])("sets the runs of `signedOut` on `fetchMe`'s 401 against the log's, recorded with `track` routed: $trackRouted", async ({
    trackRouted,
    unrouted,
  }) => {
    /** {@link statusApp} whose `start` emits `fetchMe` and `track` both. */
    const both = (routed: boolean) => {
      const base = statusApp("track", false, routed);
      const start: ReducerSpec = {
        name: "start",
        event: { kind: "ui", ev: "click" },
        apply: () => ({
          slots: {},
          emits: [
            { effect: "fetchMe", args: [] },
            { effect: "track", args: [] },
          ],
        }),
      };
      return replayableApp({
        ...base,
        reducers: (base.reducers ?? []).map((r) => (r.name === "start" ? start : r)),
      });
    };
    const recorded = await recordAwaited(both(trackRouted), ({ dispatch }) =>
      dispatch("start", {}),
    );
    const { report } = replayRecorded(both(false), recorded, {
      fetchMe: { policy: "from-log" },
      track: { policy: "from-log" },
    });
    expect([...(report.finalSlots.log as string[])].sort()).toEqual(["refused", "signedOut"]);
    expect(report.resultsUnrouted).toEqual(
      unrouted.map((u) => ({ episodeId: recorded[0]?.id, ...u })),
    );
  });

  it("reports nothing when a fixed mock, not the log, hands `track` its failure", async () => {
    const recorded = await recordTrack(true);
    const { report } = replayRecorded(replayableApp(statusApp("track")), recorded, {
      track: { policy: "fixed", outcome: "err", value: LOCKED },
    });
    expect(report.finalSlots.log).toEqual(["refused"]);
    expect(report.resultsUnrouted).toEqual([]);
  });

  it("counts a bootstrap's entry at `signedOut` once, against a later failure the log routed to `refused` alone", () => {
    const base = statusApp("track");
    const app = replayableApp({
      ...base,
      effects: {
        ...base.effects,
        ready: {
          name: "ready",
          cap: "telemetry.track",
          invoke: async () => ({ kind: "ok", value: null }),
        },
      },
      reducers: [
        ...(base.reducers ?? []),
        {
          name: "go",
          event: { kind: "effect", effect: "ready", outcome: "ok" },
          apply: () => ({ slots: {}, emits: [{ effect: "track", args: [] }] }),
        },
      ],
    });
    const red = (name: string, emits: string[] = []): EpisodeLogEntry["steps"][number] => ({
      kind: "reducer",
      name,
      "slot-diffs": [],
      emits,
    });
    const bootstrap: EpisodeLogEntry = {
      id: "ep_boot",
      trigger: { kind: "ssr.hydrate", target: "/" },
      steps: [
        { kind: "effect-start", name: "probe" },
        { kind: "effect-start", name: "ready" },
        { kind: "effect-end", name: "probe", result: "err", value: UNAUTHORIZED },
        red("signedOut"),
        { kind: "effect-end", name: "ready", result: "ok", value: null },
        red("go", ["track"]),
        { kind: "effect-start", name: "track" },
        { kind: "effect-end", name: "track", result: "err", value: LOCKED },
        red("refused"),
      ],
      status: "completed",
    };
    const report = replayInto(app, [bootstrap], () => "continue", {
      track: { policy: "from-log" },
    });
    expect(report.finalSlots.log).toEqual(["refused"]);
    expect(report.resultsUnrouted).toEqual([
      { episodeId: "ep_boot", effect: "probe", reducer: "signedOut" },
    ]);
  });
});
