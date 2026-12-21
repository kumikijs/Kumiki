import type { AppShape, EffectSpec, EpisodeLogEntry, ReducerSpec } from "@kumikijs/runtime";
import { _stdlib, mount, renderToString } from "@kumikijs/runtime";
import { describe, expect, it, vi } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import {
  recordAwaited,
  replayableApp,
  replayInto,
  replayRecorded,
} from "./helpers/episode-apps.ts";

/** What `fetchMe`, declared to fail with an `HttpError`, fails with. */
const UNAUTHORIZED = { status: 401, message: "HTTP 401", body: { _tag: "None" } };

/** What `track`, declared to fail with a record of its own, fails with: a 401 as well. */
const LOCKED = { status: 401, message: "locked" };

/**
 * An effect that fails with `value`, flagged as codegen flags one declared to fail with an
 * `HttpError`.
 */
function failingEffect(name: string, value: unknown, httpError: boolean): EffectSpec {
  return {
    name,
    cap: httpError ? "http.get" : "telemetry.track",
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
 * and `start` emits `effect`. With `init`, the app emits `effect` at mount as well.
 */
function statusApp(effect: string, init = false): Partial<AppShape> {
  return {
    slots: { log: { value: [] } },
    caps: ["http.get", "telemetry.track"],
    effects: {
      fetchMe: failingEffect("fetchMe", UNAUTHORIZED, true),
      track: failingEffect("track", LOCKED, false),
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
    const rendered = await renderToString(replayableApp(statusApp(effect, true)));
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
    { effect: "track", failure: LOCKED, missing: [{ episodeId: "ep_boot", reducer: "signedOut" }] },
    { effect: "fetchMe", failure: UNAUTHORIZED, missing: [] },
  ])("hands a bootstrap entering at that reducer $effect's failure only when it routes there", ({
    effect,
    failure,
    missing,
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
    expect(report.entryResultsMissing).toEqual(missing);
  });
});
