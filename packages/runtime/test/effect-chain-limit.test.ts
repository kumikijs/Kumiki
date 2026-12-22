import type {
  EpisodeLogEntry,
  EpisodeMockPolicy,
  ReducerSpec,
  ReplayEvent,
  ReplayObserver,
  TestResult,
} from "@kumikijs/runtime";
import { _stdlibTest } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { type ReplayableApp, replayableApp, replayInto } from "./helpers/episode-apps.ts";

const cutBefore = (reducer: string): string =>
  `effect chain still running after 10000 reducers — stopped, "${reducer}" not run`;
const CUT = cutBefore("saved");

const START: ReducerSpec = {
  name: "start",
  event: { kind: "ui", ev: "click" },
  apply: () => ({ slots: {}, emits: [{ effect: "save", args: [0] }] }),
};

const SAVE = { name: "save", cap: "", invoke: async () => ({ kind: "ok" as const, value: 1 }) };

const LOGGED: ReducerSpec = {
  name: "logged",
  event: { kind: "effect", effect: "save", outcome: "ok" },
  apply: (live) => ({ slots: { m: (live.m as number) + 1 }, emits: [] }),
};

/**
 * `start` emits `save`; each `saved`, on `save.ok`, counts one more in `n` and emits `save` again
 * until the chain has run `total` reducers, `start` included. `bump` sets `bumped`, or throws
 * under `bumpThrows`. Under `logged`, a second `save.ok` handler, `logged`, runs after each
 * `saved` and counts one more in `m`.
 */
function chainApp(
  total: number,
  { logged = false, bumpThrows = false }: { logged?: boolean; bumpThrows?: boolean } = {},
): ReplayableApp {
  return replayableApp({
    slots: {
      n: { value: 0 },
      bumped: { value: false },
      ...(logged ? { m: { value: 0 } } : {}),
    },
    effects: { save: SAVE },
    reducers: [
      START,
      {
        name: "saved",
        event: { kind: "effect", effect: "save", outcome: "ok" },
        apply: (live) => {
          const n = (live.n as number) + 1;
          return { slots: { n }, emits: n + 1 < total ? [{ effect: "save", args: [n] }] : [] };
        },
      },
      ...(logged ? [LOGGED] : []),
      {
        name: "bump",
        event: { kind: "ui", ev: "click" },
        apply: () => {
          if (bumpThrows) throw new Error("kaboom");
          return { slots: { bumped: true }, emits: [] };
        },
      },
    ],
  });
}

const ENDLESS = Number.POSITIVE_INFINITY;
const saveOk: Record<string, EpisodeMockPolicy> = {
  save: { policy: "fixed", outcome: "ok", value: 1 },
};

/** An episode whose entry reducer is `reducer`, as a click recorded it. */
const clicked = (id: string, reducer: string): EpisodeLogEntry => ({
  id,
  trigger: { kind: "ui.click", target: "Btn", payload: {} },
  status: "completed",
  steps: [{ kind: "reducer", name: reducer, "slot-diffs": [], emits: [] }],
});

/** An observer that keeps each `episode-end` in `ends`. */
function keepingEnds(): { ends: ReplayEvent[]; observer: ReplayObserver } {
  const ends: ReplayEvent[] = [];
  const observer: ReplayObserver = (ev) => {
    if (ev.kind === "episode-end") ends.push(ev);
    return "continue";
  };
  return { ends, observer };
}

/** Each of the 10000 reducers is a step, and so are its emit's `effect-start` and `effect-end`. */
const SIGNAL_UPDATE_AFTER_CUT = 3 * 10000 + 1;

describe("replay of an effect chain still running after 10000 reducers", () => {
  it("stops it there and reports the reducer it did not run, on the episode's end", () => {
    const { ends, observer } = keepingEnds();
    const report = replayInto(chainApp(ENDLESS), [clicked("ep_1", "start")], observer, saveOk);
    const chainCut = { reducer: "saved", message: CUT };
    expect(ends).toEqual([{ kind: "episode-end", episodeId: "ep_1", chainCut }]);
    expect(report.chainsCut).toEqual([{ episodeId: "ep_1", ...chainCut }]);
    // `start` and 9999 `saved`s ran.
    expect(report.finalSlots.n).toBe(9999);
    expect(report.panics).toEqual([]);
  });

  it("replays the episodes after it", () => {
    const episodes = [clicked("ep_1", "start"), clicked("ep_2", "bump")];
    const report = replayInto(chainApp(ENDLESS), episodes, undefined, saveOk);
    expect(report.chainsCut.map((c) => c.episodeId)).toEqual(["ep_1"]);
    expect(report.finalSlots).toEqual({ n: 9999, bumped: true });
    expect(report.replayed).toBe(2);
  });

  it.each<[number, number, string[]]>([
    [9999, 9998, []],
    [10000, 9999, []],
    [10001, 9999, ["ep_1"]],
  ])("runs a chain of %i reducers to %i, cutting it only past 10000", (total, n, cut) => {
    const { ends, observer } = keepingEnds();
    const report = replayInto(chainApp(total), [clicked("ep_1", "start")], observer, saveOk);
    expect(report.finalSlots.n).toBe(n);
    expect(report.chainsCut.map((c) => c.episodeId)).toEqual(cut);
    expect(ends.filter((ev) => ev.kind === "episode-end" && ev.chainCut).length).toBe(cut.length);
  });

  it.each<[string, ReplayObserver, number | undefined]>([
    ["the observer stops", (ev) => (ev.kind === "signal-update" ? "stop" : "continue"), undefined],
    ["untilStep names it", () => "continue", SIGNAL_UPDATE_AFTER_CUT],
  ])("reports it when replay stops on the signal-update after it (%s)", (_, observer, until) => {
    const episodes = [clicked("ep_1", "start"), clicked("ep_2", "bump")];
    const report = replayInto(chainApp(ENDLESS), episodes, observer, saveOk, until);
    expect(report.stoppedAt).toBe(SIGNAL_UPDATE_AFTER_CUT);
    expect(report.chainsCut).toEqual([{ episodeId: "ep_1", reducer: "saved", message: CUT }]);
    expect(report.finalSlots).toEqual({ n: 9999, bumped: false });
  });

  it("counts each handler of a result as a reducer, naming the one it did not run", () => {
    const app = chainApp(ENDLESS, { logged: true });
    const report = replayInto(app, [clicked("ep_1", "start")], undefined, saveOk);
    const cut = cutBefore("logged");
    expect(report.chainsCut).toEqual([{ episodeId: "ep_1", reducer: "logged", message: cut }]);
    // `start`, then 5000 `saved`s, each but the last followed by a `logged`.
    expect(report.finalSlots).toEqual({ n: 5000, m: 4999, bumped: false });
  });
});

describe("an episode-test over an effect chain still running after 10000 reducers", () => {
  const episodeTest = (
    episodes: EpisodeLogEntry[],
    ex: Parameters<typeof _stdlibTest.runEpisodeTest>[0]["expect"],
    app: ReplayableApp = chainApp(ENDLESS),
  ): TestResult =>
    _stdlibTest.runEpisodeTest({ name: "endless", app, episodes, mocks: saveOk, expect: ex });

  const cutShort = (actual: string): TestResult => ({
    name: "endless",
    pass: false,
    expected: "every effect chain ended",
    actual,
    diffAt: "episodes",
  });

  it.each([
    ["nothing", {}],
    ["no-panics + no-errors", { noPanics: true, noErrors: true }],
    ["slots-equal the slots it stopped at", { slotsEqual: { n: 9999 } }],
    ["slots-equal: from-log", { slotsEqual: "from-log" as const }],
  ])("fails, naming the episode and the reducer, whatever expect names (%s)", (_, ex) => {
    expect(episodeTest([clicked("ep_1", "start")], ex)).toEqual(cutShort(`ep_1: ${CUT}`));
  });

  it("fails for it ahead of a panic in a later episode", () => {
    const app = chainApp(ENDLESS, { bumpThrows: true });
    const episodes = [clicked("ep_1", "start"), clicked("ep_2", "bump")];
    expect(episodeTest(episodes, { noPanics: true }, app)).toEqual(cutShort(`ep_1: ${CUT}`));
  });

  it("names each episode it cut", () => {
    const episodes = [clicked("ep_1", "start"), clicked("ep_2", "start")];
    expect(episodeTest(episodes, {})).toEqual(cutShort(`ep_1: ${CUT}; ep_2: ${CUT}`));
  });

  it("passes a chain that ends at the 10000th reducer", () => {
    const ex = { slotsEqual: { n: 9999 }, noPanics: true, noErrors: true };
    const app = chainApp(10000);
    expect(episodeTest([clicked("ep_1", "start")], ex, app)).toEqual({
      name: "endless",
      pass: true,
    });
  });
});

describe("a reducer-test whose mocks keep its effect chain running past 10000 reducers", () => {
  type FlowExpect = Parameters<typeof _stdlibTest.runReducerTestFlow>[0]["expect"];

  const flow = (total: number, ex: FlowExpect, logged = false) => {
    const app = chainApp(total, { logged });
    const result = _stdlibTest.runReducerTestFlow({
      name: "t",
      app,
      target: "start",
      el: {},
      mocks: { save: { outcome: "ok", value: 1 } },
      expect: ex,
    });
    return { result, n: app.live.n, m: app.live.m };
  };
  const slots = (n: number): FlowExpect => ({ kind: "state", slots: { n }, effects: [] });

  it.each<[string, FlowExpect]>([
    ["the slots it stopped at", slots(9999)],
    ["the slots it would never reach", slots(10000)],
    ["a panic", { kind: "panic", message: "boom" }],
  ])("fails, naming the reducer it did not run, whatever expect names (%s)", (_, ex) => {
    const { result, n } = flow(ENDLESS, ex);
    expect(result).toEqual({
      name: "t",
      pass: false,
      expected: "the effect chain ended",
      actual: CUT,
      diffAt: "(effect chain cut)",
    });
    // The reducer under test and 9999 `saved`s ran.
    expect(n).toBe(9999);
  });

  // An `expect` that did not evaluate names nothing to hold the stopped chain to.
  it("runs the chain to its cut, then fails at (expect) when expect did not evaluate", () => {
    const { result, n } = flow(ENDLESS, { kind: "unevaluated", panic: "x" });
    expect(result).toEqual({
      name: "t",
      pass: false,
      expected: "an expect that evaluates",
      actual: 'panic: "x"',
      diffAt: "(expect)",
    });
    expect(n).toBe(9999);
  });

  it.each<[number, number, boolean]>([
    [9999, 9998, true],
    [10000, 9999, true],
    [10001, 9999, false],
  ])("runs a chain of %i reducers to %i, failing it only past 10000", (total, n, pass) => {
    const run = flow(total, slots(total - 1));
    expect(run.n).toBe(n);
    expect(run.result.pass).toBe(pass);
  });

  it("counts each handler of a result as a reducer, naming the one it did not run", () => {
    const { result, n, m } = flow(ENDLESS, slots(5000), true);
    expect(result).toMatchObject({ pass: false, actual: cutBefore("logged") });
    // The reducer under test, then 5000 `saved`s, each but the last followed by a `logged`.
    expect({ n, m }).toEqual({ n: 5000, m: 4999 });
  });

  it("counts the reducer `app.http` names for a status, naming it when it is not run", () => {
    // `save` has no .err reducer, so each 401 goes to `reauth`, which emits `save` again.
    const reauth: ReducerSpec = {
      name: "reauth",
      event: { kind: "lifecycle", name: "app.http-401" },
      apply: (live) => ({
        slots: { n: (live.n as number) + 1 },
        emits: [{ effect: "save", args: [0] }],
      }),
    };
    const app = replayableApp({
      slots: { n: { value: 0 } },
      effects: { save: { ...SAVE, httpError: true } },
      http: { on401: "reauth" },
      reducers: [START, reauth],
    });
    const result = _stdlibTest.runReducerTestFlow({
      name: "t",
      app,
      target: "start",
      el: {},
      mocks: { save: { outcome: "err", value: { status: 401, message: "HTTP 401" } } },
      expect: slots(9999),
    });
    expect(result).toEqual({
      name: "t",
      pass: false,
      expected: "the effect chain ended",
      actual: cutBefore("reauth"),
      diffAt: "(effect chain cut)",
    });
    // The reducer under test and 9999 `reauth`s ran.
    expect(app.live.n).toBe(9999);
  });
});
