import type {
  EpisodeLogEntry,
  EpisodeMockPolicy,
  ReplayEvent,
  ReplayReport,
  TestResult,
} from "@kumikijs/runtime";
import { _stdlibTest, replayEpisodes } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { type ReplayableApp, replayableApp } from "./helpers/episode-apps.ts";

const CUT = 'effect chain still running after 10000 reducers — stopped, "saved" not run';

/**
 * `start` emits `save`; each `saved`, on `save.ok`, counts one more in `n` and emits `save` again
 * until the chain has run `total` reducers, `start` included. `bump` sets `bumped`.
 */
function chainApp(total: number): ReplayableApp {
  return replayableApp({
    slots: { n: { value: 0 }, bumped: { value: false } },
    effects: { save: { name: "save", cap: "", invoke: async () => ({ kind: "ok", value: 1 }) } },
    reducers: [
      {
        name: "start",
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: {}, emits: [{ effect: "save", args: [0] }] }),
      },
      {
        name: "saved",
        event: { kind: "effect", effect: "save", outcome: "ok" },
        apply: (live) => {
          const n = (live.n as number) + 1;
          return { slots: { n }, emits: n + 1 < total ? [{ effect: "save", args: [n] }] : [] };
        },
      },
      {
        name: "bump",
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: { bumped: true }, emits: [] }),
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

/** Replay `episodes` against `app` with `save` answered `ok`, keeping each `episode-end`. */
function replayChain(
  app: ReplayableApp,
  episodes: EpisodeLogEntry[],
): { report: ReplayReport; ends: ReplayEvent[] } {
  const ends: ReplayEvent[] = [];
  const report = replayEpisodes({
    app,
    episodes,
    mocks: saveOk,
    observer: (ev) => {
      if (ev.kind === "episode-end") ends.push(ev);
      return "continue";
    },
  });
  return { report, ends };
}

describe("replay of an effect chain still running after 10000 reducers", () => {
  it("stops it there and reports the reducer it did not run, on the episode's end", () => {
    const { report, ends } = replayChain(chainApp(ENDLESS), [clicked("ep_1", "start")]);
    const chainCut = { reducer: "saved", message: CUT };
    expect(ends).toEqual([{ kind: "episode-end", episodeId: "ep_1", chainCut }]);
    expect(report.chainsCut).toEqual([{ episodeId: "ep_1", ...chainCut }]);
    // `start` and 9999 `saved`s ran.
    expect(report.finalSlots.n).toBe(9999);
    expect(report.panics).toEqual([]);
  });

  it("replays the episodes after it", () => {
    const app = chainApp(ENDLESS);
    const { report } = replayChain(app, [clicked("ep_1", "start"), clicked("ep_2", "bump")]);
    expect(report.chainsCut.map((c) => c.episodeId)).toEqual(["ep_1"]);
    expect(report.finalSlots).toEqual({ n: 9999, bumped: true });
    expect(report.replayed).toBe(2);
  });

  it.each<[number, number, string[]]>([
    [9999, 9998, []],
    [10000, 9999, []],
    [10001, 9999, ["ep_1"]],
  ])("runs a chain of %i reducers to %i, cutting it only past 10000", (total, n, cut) => {
    const { report, ends } = replayChain(chainApp(total), [clicked("ep_1", "start")]);
    expect(report.finalSlots.n).toBe(n);
    expect(report.chainsCut.map((c) => c.episodeId)).toEqual(cut);
    expect(ends.filter((ev) => ev.kind === "episode-end" && ev.chainCut).length).toBe(cut.length);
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
    const app = chainApp(ENDLESS);
    app.reducers[2]!.apply = () => {
      throw new Error("kaboom");
    };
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

  const flow = (total: number, ex: FlowExpect) => {
    const app = chainApp(total);
    const result = _stdlibTest.runReducerTestFlow({
      name: "t",
      app,
      target: "start",
      el: {},
      mocks: { save: { outcome: "ok", value: 1 } },
      expect: ex,
    });
    return { result, n: app.live.n };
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

  it.each<[number, number, boolean]>([
    [9999, 9998, true],
    [10000, 9999, true],
    [10001, 9999, false],
  ])("runs a chain of %i reducers to %i, failing it only past 10000", (total, n, pass) => {
    const run = flow(total, slots(total - 1));
    expect(run.n).toBe(n);
    expect(run.result.pass).toBe(pass);
  });
});
