import type {
  EffectSpec,
  EmitSpec,
  Episode,
  EpisodeLogEntry,
  EpisodeMockPolicy,
  ReducerSpec,
  ReplayEvent,
} from "@kumikijs/runtime";
import { _stdlibTest, createEpisodeLogger, hydrate } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as _stdlibCore from "../src/stdlib.ts";
import { lifecycleReducer } from "./helpers/app.ts";
import { recordedRender } from "./helpers/bootstrap.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
  type Beat,
  beatsOf,
  eventBeat,
  type LoggedMount,
  type ReplayableApp,
  recordAwaited,
  recordDispatch,
  replayableApp,
  replayInto,
  replayRecorded,
  stepBeat,
} from "./helpers/episode-apps.ts";

beforeEach(() => {
  captureConsole("error");
  captureConsole("warn");
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** What an `app.error` reducer was handed, as it reached the reducer. */
type Seen = { reducer: string; event: unknown };

/**
 * An `app.error` reducer named `name` that counts the reports, keeps the last message, notes what
 * it was handed in `seen`, and emits `emits`. With `stamps`, it also keeps a `random()` draw in
 * `stamp`, which the run records as an `env-read` of its step.
 */
function catcher(
  name: string,
  seen: Seen[],
  { emits = [], stamps = false }: { emits?: EmitSpec[]; stamps?: boolean } = {},
): ReducerSpec {
  return {
    ...lifecycleReducer("app.error", (live, payload) => {
      seen.push({ reducer: name, event: payload.$event });
      const event = payload.$event as { message: string };
      return {
        slots: {
          ...live,
          caught: (live.caught as number) + 1,
          last: event.message,
          ...(stamps ? { stamp: _stdlibCore.random() } : {}),
        },
        emits,
      };
    }),
    name,
  };
}

type Shape = {
  /** What `submit`, the reducer a click runs, emits, in order; nothing when it panics. */
  emits?: EmitSpec[];
  /** `submit` throws in place of returning. */
  panics?: boolean;
  /** `ticked`, the `tick` effect's `.ok` reducer, throws. */
  tickedPanics?: boolean;
  /** What `ticked` emits when it does not throw. */
  tickedEmits?: EmitSpec[];
  /** `tick` has a second `.ok` reducer, `ticked-too`, which keeps `"ticked"` in `last`. */
  tickedToo?: boolean;
  /** The program's `app.init`. */
  init?: EmitSpec[];
  /** The policy of `save`, the one effect gated on a capability. */
  policy?: EffectSpec["policy"];
  /** The program's `app.error` reducers, made over the `seen` list they write to. */
  catchers?: (seen: Seen[]) => ReducerSpec[];
};

/** A reducer that runs on `tick`'s `.ok` result. */
const onTicked = (name: string, apply: ReducerSpec["apply"]): ReducerSpec => ({
  name,
  event: { kind: "effect", effect: "tick", outcome: "ok" },
  apply,
});

/**
 * An app whose `submit` click either panics or emits, with `save` gated on `storage.write`, which
 * `app.caps` does not declare, and `tick`, a presentation effect whose `.ok` reducer is `ticked`.
 */
function shaped(shape: Shape, seen: Seen[]): ReplayableApp {
  const catchers = shape.catchers ?? ((s) => [catcher("on-panic", s)]);
  return replayableApp({
    slots: {
      caught: { value: 0 },
      last: { value: "-" },
      ticks: { value: 0 },
      stamp: { value: 0 },
    },
    caps: [],
    init: shape.init ?? [],
    effects: {
      save: {
        name: "save",
        cap: "storage.write",
        ...(shape.policy ? { policy: shape.policy } : {}),
        invoke: async () => ({ kind: "ok", value: "stored" }),
      },
      tick: { name: "tick", cap: "", invoke: async () => ({ kind: "ok", value: 1 }) },
    },
    reducers: [
      {
        name: "submit",
        event: { kind: "ui", ev: "click" },
        apply: (live) => {
          if (shape.panics) throw new Error("boom");
          return { slots: live, emits: shape.emits ?? [] };
        },
      },
      onTicked("ticked", (live) => {
        if (shape.tickedPanics) throw new Error("tick went wrong");
        return {
          slots: { ...live, ticks: (live.ticks as number) + 1 },
          emits: shape.tickedEmits ?? [],
        };
      }),
      ...(shape.tickedToo
        ? [onTicked("ticked-too", (live) => ({ slots: { ...live, last: "ticked" }, emits: [] }))]
        : []),
      ...catchers(seen),
    ],
  });
}

/** Clicks `submit`. */
const clickSubmit = ({ dispatch }: LoggedMount): void => {
  dispatch("submit", {});
};

/** `tick`'s result as the log recorded it. */
const TICK_FROM_LOG: Record<string, EpisodeMockPolicy> = { tick: { policy: "from-log" } };

/** The beats of every step `recorded` holds, across its episodes. */
const recordedBeats = (recorded: readonly Episode[]): Beat[] =>
  beatsOf(
    recorded.flatMap((ep) => ep.steps),
    stepBeat,
  );

/**
 * The slot diffs of each `reducer` step `recorded` holds, by reducer, keeping those that changed
 * the slot: the run records each slot a batch writes, and replay each it changes.
 */
const recordedDiffs = (recorded: readonly Episode[]): { name: string; diffs: unknown }[] =>
  recorded.flatMap((ep) =>
    ep.steps.flatMap((s) =>
      s.kind === "reducer"
        ? [
            {
              name: s.name,
              diffs: s["slot-diffs"].filter(
                (d) => JSON.stringify(d.before) !== JSON.stringify(d.after),
              ),
            },
          ]
        : [],
    ),
  );

/** The slot diffs of each `reducer` event replay made, by reducer. */
const replayedDiffs = (events: readonly ReplayEvent[]): { name: string; diffs: unknown }[] =>
  events.flatMap((ev) => (ev.kind === "reducer" ? [{ name: ev.name, diffs: ev.slotDiffs }] : []));

/** The values of `app`'s slots in its live map, as a run or a replay left them. */
const slotsOf = (app: ReplayableApp): Record<string, unknown> =>
  Object.fromEntries(Object.keys(app.slots).map((k) => [k, app.live[k]]));

const NO_EFFECT: Beat = {
  kind: "panic",
  message: `effect "sve" is not declared in app.effects`,
  category: "effect",
  location: `effect "sve"`,
};
const REFUSED: Beat = {
  kind: "panic",
  message: `capability "storage.write" is not declared in app.caps`,
  category: "capability",
  location: `effect "save"`,
};
/** The panic of `reducer`, whose body threw `message`. */
const REDUCER_PANIC = (reducer: string, message: string): Beat => ({
  kind: "panic",
  message,
  category: "reducer",
  location: `reducer "${reducer}"`,
});
const ran = (name: string): Beat => ({ kind: "reducer", name });

const SVE: EmitSpec = { effect: "sve", args: [] };
const SAVE: EmitSpec = { effect: "save", args: ["draft"] };
const TICK: EmitSpec = { effect: "tick", args: [] };
const QUEUE = { kind: "queue" as const };
const DEBOUNCE = { kind: "debounce" as const, ms: 1 };
const twoCatchers = (seen: Seen[]): ReducerSpec[] => [
  catcher("first", seen),
  catcher("second", seen),
];

describe("replay runs the app.error reducers the run ran", () => {
  it.each([
    {
      failure: "a reducer's panic",
      shape: { panics: true },
      episodes: 1,
      beats: [REDUCER_PANIC("submit", "boom"), ran("on-panic")],
    },
    {
      failure: "an emit naming no effect",
      shape: { emits: [SVE] },
      episodes: 1,
      beats: [ran("submit"), NO_EFFECT, ran("on-panic")],
    },
    {
      failure: "an emit whose capability app.caps lacks",
      shape: { emits: [SAVE] },
      episodes: 1,
      beats: [ran("submit"), REFUSED, ran("on-panic")],
    },
    {
      failure: "the same emit under latest, which checks the capability at the emit",
      shape: { emits: [SAVE], policy: { kind: "latest" as const } },
      episodes: 1,
      beats: [ran("submit"), REFUSED, ran("on-panic")],
    },
    {
      failure: "the same emit under queue, whose app.error reducers run in an episode of their own",
      shape: { emits: [SAVE], policy: QUEUE },
      episodes: 2,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "save" },
        REFUSED,
        { kind: "effect-cancel", name: "save" },
        ran("on-panic"),
      ],
    },
    {
      failure:
        "the same emit under debounce, whose app.error reducers run in an episode of their own",
      shape: { emits: [SAVE], policy: DEBOUNCE },
      episodes: 2,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "save" },
        REFUSED,
        { kind: "effect-cancel", name: "save" },
        ran("on-panic"),
      ],
    },
    {
      failure: "the same emit under queue, told to two app.error reducers in an episode each",
      shape: { emits: [SAVE], policy: QUEUE, catchers: twoCatchers },
      episodes: 3,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "save" },
        REFUSED,
        { kind: "effect-cancel", name: "save" },
        ran("first"),
        ran("second"),
      ],
    },
    {
      failure: "the same emit under debounce, told to two app.error reducers in an episode each",
      shape: { emits: [SAVE], policy: DEBOUNCE, catchers: twoCatchers },
      episodes: 3,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "save" },
        REFUSED,
        { kind: "effect-cancel", name: "save" },
        ran("first"),
        ran("second"),
      ],
    },
    {
      failure: "an emit naming no effect, before the emit beside it goes out",
      shape: { emits: [SVE, TICK] },
      episodes: 1,
      beats: [
        ran("submit"),
        NO_EFFECT,
        ran("on-panic"),
        { kind: "effect-start", name: "tick" },
        { kind: "effect-end", name: "tick" },
        ran("ticked"),
      ],
    },
    {
      failure: "a panic in an effect's .ok reducer",
      shape: { emits: [TICK], tickedPanics: true },
      episodes: 1,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "tick" },
        { kind: "effect-end", name: "tick" },
        REDUCER_PANIC("ticked", "tick went wrong"),
        ran("on-panic"),
      ],
    },
    {
      failure: "a panic in the first of an effect's two .ok reducers, ahead of the second",
      shape: { emits: [TICK], tickedPanics: true, tickedToo: true },
      episodes: 1,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "tick" },
        { kind: "effect-end", name: "tick" },
        REDUCER_PANIC("ticked", "tick went wrong"),
        ran("on-panic"),
        ran("ticked-too"),
      ],
    },
    {
      failure: "a reducer's panic, told to two app.error reducers in the order they are declared",
      shape: { panics: true, catchers: twoCatchers },
      episodes: 1,
      beats: [REDUCER_PANIC("submit", "boom"), ran("first"), ran("second")],
    },
    {
      failure: "two emits naming no effect, each told to an app.error reducer that reads random()",
      shape: {
        emits: [SVE, SVE],
        catchers: (seen: Seen[]) => [catcher("on-panic", seen, { stamps: true })],
      },
      episodes: 1,
      beats: [ran("submit"), NO_EFFECT, ran("on-panic"), NO_EFFECT, ran("on-panic")],
    },
  ])("after $failure", async (row) => {
    const liveSeen: Seen[] = [];
    const live = shaped(row.shape, liveSeen);
    const recorded = await recordAwaited(live, clickSubmit, row.episodes);
    expect(recordedBeats(recorded)).toEqual(row.beats);

    const replaySeen: Seen[] = [];
    const { report, events } = replayRecorded(
      shaped(row.shape, replaySeen),
      recorded,
      TICK_FROM_LOG,
    );

    expect(beatsOf(events, eventBeat)).toEqual(row.beats);
    expect(replaySeen).toEqual(liveSeen);
    expect(replayedDiffs(events)).toEqual(recordedDiffs(recorded));
    expect(report.finalSlots).toEqual(slotsOf(live));
    expect(report.envDrift).toEqual({ live: 0, unused: 0, malformed: 0 });
    expect(report.panics).toHaveLength(row.beats.filter((b) => b.kind === "panic").length);
  });

  it.each([
    {
      failure: "panics in its body",
      catchers: (seen: Seen[]) => [
        lifecycleReducer("app.error", () => {
          throw new Error("the handler broke too");
        }),
        catcher("second", seen),
      ],
      beats: [
        REDUCER_PANIC("submit", "boom"),
        REDUCER_PANIC("r-apperror", "the handler broke too"),
        ran("second"),
      ],
    },
    {
      failure: "emits an effect the dispatcher refuses",
      catchers: (seen: Seen[]) => [catcher("on-panic", seen, { emits: [SVE] })],
      beats: [REDUCER_PANIC("submit", "boom"), ran("on-panic"), NO_EFFECT],
    },
  ])("does not tell app.error about an app.error reducer that $failure", async (row) => {
    const liveSeen: Seen[] = [];
    const shape = { panics: true, catchers: row.catchers };
    const live = shaped(shape, liveSeen);
    const recorded = await recordAwaited(live, clickSubmit);
    expect(recordedBeats(recorded)).toEqual(row.beats);

    const replaySeen: Seen[] = [];
    const { report, events } = replayRecorded(shaped(shape, replaySeen), recorded);

    expect(beatsOf(events, eventBeat)).toEqual(row.beats);
    expect(replaySeen).toEqual(liveSeen);
    expect(report.finalSlots).toEqual(slotsOf(live));
    expect(report.panics).toHaveLength(2);
  });

  it.each([
    { kind: "once" as const },
    { kind: "throttle" as const, ms: 1000 },
  ])("tells app.error about each refused emit under $kind, where the run told it about the one that launched", async (policy) => {
    const shape = {
      emits: [SAVE, SAVE],
      policy,
      catchers: (seen: Seen[]) => [catcher("on-panic", seen, { stamps: true })],
    };
    const liveSeen: Seen[] = [];
    const live = shaped(shape, liveSeen);
    const recorded = await recordAwaited(live, clickSubmit);
    expect(recordedBeats(recorded)).toEqual([ran("submit"), REFUSED, ran("on-panic")]);

    const replaySeen: Seen[] = [];
    const { report, events } = replayRecorded(shaped(shape, replaySeen), recorded);

    expect(beatsOf(events, eventBeat)).toEqual([
      ran("submit"),
      REFUSED,
      ran("on-panic"),
      REFUSED,
      ran("on-panic"),
    ]);
    // Both refusals are the same emit's, so the extra run is handed what the first was.
    expect(replaySeen).toEqual([liveSeen[0], liveSeen[0]]);
    // The extra run finds no recorded read left for its `random()`, and draws a live one.
    expect(report.envDrift).toEqual({ live: 1, unused: 0, malformed: 0 });
    expect(report.finalSlots).toEqual({
      ...slotsOf(live),
      caught: 2,
      stamp: expect.any(Number),
    });
  });

  it("replays what an app.error reducer emitted, and the reducers its result runs", async () => {
    const shape = {
      panics: true,
      catchers: (seen: Seen[]) => [catcher("on-panic", seen, { emits: [TICK] })],
    };
    const liveSeen: Seen[] = [];
    const live = shaped(shape, liveSeen);
    const recorded = await recordAwaited(live, clickSubmit);
    expect(recordedBeats(recorded)).toEqual([
      REDUCER_PANIC("submit", "boom"),
      ran("on-panic"),
      { kind: "effect-start", name: "tick" },
      { kind: "effect-end", name: "tick" },
      ran("ticked"),
    ]);

    const replaySeen: Seen[] = [];
    const { report, events } = replayRecorded(shaped(shape, replaySeen), recorded, TICK_FROM_LOG);

    expect(beatsOf(events, eventBeat)).toEqual(recordedBeats(recorded));
    expect(replaySeen).toEqual(liveSeen);
    expect(replayedDiffs(events)).toEqual(recordedDiffs(recorded));
    expect(report.finalSlots).toEqual(slotsOf(live));
  });

  it("runs no app.error reducer for a bind write replay cannot make, which raised no panic live", () => {
    const seen: Seen[] = [];
    const app = shaped({}, seen);
    app.slots.rows = { value: [] };
    app.live.rows = [];
    const log: EpisodeLogEntry[] = [
      {
        id: "ep_bind",
        trigger: { kind: "ui.input", target: "Row" },
        steps: [
          { kind: "bind", slot: "rows", path: [{ at: 3 }, "title"], value: "x", "slot-diffs": [] },
        ],
        status: "completed",
      },
    ];

    const report = replayInto(app, log);

    expect(report.panics.map((p) => p.category)).toEqual(["bind"]);
    expect(seen).toEqual([]);
    expect(report.finalSlots.caught).toBe(0);
  });

  it.each([
    { failure: "a reducer's panic", shape: { panics: true } },
    { failure: "an emit whose capability app.caps lacks", shape: { emits: [SAVE] } },
  ])("fails no-panics, and nothing else, on $failure told to app.error", (row) => {
    const episodes = recordDispatch(shaped(row.shape, []), "submit");
    const run = (noPanics: boolean) =>
      _stdlibTest.runEpisodeTest({
        name: "catches",
        app: shaped(row.shape, []),
        episodes,
        mocks: {},
        expect: { slotsEqual: "from-log", noPanics },
      });

    expect(run(false)).toMatchObject({ pass: true });
    expect(run(true)).toMatchObject({ pass: false, diffAt: "panics" });
  });
});

describe("replay stopping where an app.error reducer runs", () => {
  /** Stops at the step of the reducer named `name`. */
  const atReducer =
    (name: string): ((ev: ReplayEvent) => boolean) =>
    (ev) =>
      ev.kind === "reducer" && ev.name === name;

  it.each([
    {
      where: "at the app.error reducer a reducer's panic ran",
      shape: { panics: true },
      stop: { at: atReducer("on-panic") },
      beats: [REDUCER_PANIC("submit", "boom"), ran("on-panic")],
      told: 1,
    },
    {
      where: "at the app.error reducer a refused emit ran, before the emit beside it goes out",
      shape: { emits: [SVE, TICK] },
      stop: { at: atReducer("on-panic") },
      beats: [ran("submit"), NO_EFFECT, ran("on-panic")],
      told: 1,
    },
    {
      where: "after the refusal's panic step, so no app.error reducer runs",
      shape: { emits: [SAVE] },
      stop: { untilStep: 2 },
      beats: [ran("submit"), REFUSED],
      told: 0,
    },
    {
      where:
        "at the first of two app.error reducers a refused emit ran, so the second does not run",
      shape: { emits: [SVE], catchers: twoCatchers },
      stop: { at: atReducer("first") },
      beats: [ran("submit"), NO_EFFECT, ran("first")],
      told: 1,
    },
  ])("stops $where", async (row) => {
    const liveSeen: Seen[] = [];
    const recorded = await recordAwaited(shaped(row.shape, liveSeen), clickSubmit);

    const replaySeen: Seen[] = [];
    const { report, events } = replayRecorded(
      shaped(row.shape, replaySeen),
      recorded,
      TICK_FROM_LOG,
      row.stop,
    );

    expect(beatsOf(events, eventBeat)).toEqual(row.beats);
    expect(report.stoppedAt).toBe(row.beats.length);
    expect(replaySeen).toEqual(liveSeen.slice(0, row.told));
    expect(report.finalSlots).toMatchObject({ caught: row.told, ticks: 0 });
  });
});

describe("replay of a server-rendered bootstrap, where the server told no app.error reducer", () => {
  it.each([
    {
      failure: "a panic in an init effect's .ok reducer",
      shape: { init: [TICK], tickedPanics: true },
      beats: [REDUCER_PANIC("ticked", "tick went wrong")],
    },
    {
      failure: "an emit the dispatcher refuses from an init effect's .ok reducer",
      shape: { init: [TICK], tickedEmits: [SAVE] },
      beats: [ran("ticked"), REFUSED],
    },
  ])("tells none after $failure", async (row) => {
    const liveSeen: Seen[] = [];
    const live = shaped(row.shape, liveSeen);
    const { rendered, recorded: bootstrapEpisode } = await recordedRender(live);
    const root = freshRoot();
    const hydrated = hydrate(
      live,
      root,
      { ...rendered, bootstrapEpisode },
      { episodeLogger: createEpisodeLogger() },
    );
    const recorded = hydrated.episodes();
    hydrated.dispose();
    root.remove();
    expect(recorded.map((ep) => ep.trigger.kind)).toEqual(["ssr.hydrate"]);
    expect(liveSeen).toEqual([]);

    const replaySeen: Seen[] = [];
    const { report, events } = replayRecorded(shaped(row.shape, replaySeen), recorded);

    expect(beatsOf(events, eventBeat)).toEqual(row.beats);
    expect(replaySeen).toEqual([]);
    expect(report.finalSlots).toEqual(slotsOf(live));
  });
});
