import type {
  AppShape,
  EffectSpec,
  EmitSpec,
  EpisodeLogEntry,
  EpisodeStep,
  ReducerSpec,
  ReplayEvent,
  ReplayReport,
} from "@kumikijs/runtime";
import { replayEpisodes } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lifecycleReducer } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { mountLogged, replayableApp } from "./helpers/episode-apps.ts";

beforeEach(() => {
  captureConsole("error");
  captureConsole("warn");
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A step, or a replayed event of one, by what it is and what it names. */
type Beat = {
  kind: string;
  name?: string;
  category?: string | undefined;
  location?: string | undefined;
};

function stepBeat(s: EpisodeStep): Beat | undefined {
  switch (s.kind) {
    case "reducer":
    case "effect-start":
    case "effect-end":
      return { kind: s.kind, name: s.name };
    case "effect-cancel":
      return { kind: s.kind, name: s.targetId };
    case "panic":
      return { kind: s.kind, category: s.category, location: s.location };
    default:
      return undefined;
  }
}

function eventBeat(ev: ReplayEvent): Beat | undefined {
  switch (ev.kind) {
    case "reducer":
    case "effect-start":
    case "effect-end":
    case "effect-cancel":
      return { kind: ev.kind, name: ev.name };
    case "panic":
      return { kind: ev.kind, category: ev.category, location: ev.location };
    default:
      return undefined;
  }
}

/** What an `app.error` reducer was handed, as it reached the reducer. */
type Seen = { reducer: string; event: unknown };

/** An `app.error` reducer named `name` that counts the reports, keeps the last message, and notes what it was handed in `seen`. */
function catcher(name: string, seen: Seen[], emits: EmitSpec[] = []): ReducerSpec {
  return {
    ...lifecycleReducer("app.error", (live, payload) => {
      seen.push({ reducer: name, event: payload.$event });
      const event = payload.$event as { message: string };
      return {
        slots: { ...live, caught: (live.caught as number) + 1, last: event.message },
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
  /** The policy of `save`, the one effect gated on a capability. */
  policy?: EffectSpec["policy"];
  /** The program's `app.error` reducers, made over the `seen` list they write to. */
  catchers?: (seen: Seen[]) => ReducerSpec[];
};

/**
 * An app whose `submit` click either panics or emits, with `save` gated on `storage.write`, which
 * `app.caps` does not declare, and `tick`, a presentation effect whose `.ok` reducer is `ticked`.
 */
function shaped(shape: Shape, seen: Seen[]): ReturnType<typeof replayableApp> {
  const catchers = shape.catchers ?? ((s) => [catcher("on-panic", s)]);
  return replayableApp({
    slots: { caught: { value: 0 }, last: { value: "-" }, ticks: { value: 0 } },
    caps: [],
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
      {
        name: "ticked",
        event: { kind: "effect", effect: "tick", outcome: "ok" },
        apply: (live) => {
          if (shape.tickedPanics) throw new Error("tick went wrong");
          return { slots: { ...live, ticks: (live.ticks as number) + 1 }, emits: [] };
        },
      },
      ...catchers(seen),
    ],
  });
}

/**
 * Click `submit` on a live mount of `app`, wait for the `episodes` it logs, and hand back their
 * steps as beats and the log as it reads back from a log line.
 */
async function recordClick(
  app: AppShape,
  episodes: number,
): Promise<{ log: EpisodeLogEntry[]; beats: Beat[] }> {
  const mounted = mountLogged(app);
  try {
    mounted.dispatch("submit", {});
    await vi.waitFor(() => expect(mounted.logger.list()).toHaveLength(episodes));
    // A result still on its way would add steps to an episode after this; none of these has one.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const recorded = mounted.logger.list();
    return {
      log: JSON.parse(JSON.stringify(recorded)) as EpisodeLogEntry[],
      beats: recorded.flatMap((ep) => ep.steps.flatMap((s) => stepBeat(s) ?? [])),
    };
  } finally {
    mounted.dispose();
  }
}

/** Replay `log` against `app`, `tick` from the log. */
function replayLog(
  app: ReturnType<typeof replayableApp>,
  log: EpisodeLogEntry[],
): { report: ReplayReport; events: ReplayEvent[] } {
  const events: ReplayEvent[] = [];
  const report = replayEpisodes({
    app: {
      live: app.live,
      slots: app.slots,
      reducers: app.reducers,
      effects: app.effects,
      caps: app.caps,
    },
    episodes: log,
    mocks: { tick: { policy: "from-log" } },
    observer: (ev) => {
      events.push(ev);
      return "continue";
    },
  });
  return { report, events };
}

const NO_EFFECT = { kind: "panic", category: "effect", location: `effect "sve"` };
const REFUSED = { kind: "panic", category: "capability", location: `effect "save"` };
const REDUCER_PANIC = (reducer: string): Beat => ({
  kind: "panic",
  category: "reducer",
  location: `reducer "${reducer}"`,
});
const ran = (name: string): Beat => ({ kind: "reducer", name });

describe("replay runs the app.error reducers the run ran", () => {
  it.each([
    {
      failure: "a reducer's panic",
      shape: { panics: true },
      episodes: 1,
      beats: [REDUCER_PANIC("submit"), ran("on-panic")],
      caught: 1,
    },
    {
      failure: "an emit naming no effect",
      shape: { emits: [{ effect: "sve", args: [] }] },
      episodes: 1,
      beats: [ran("submit"), NO_EFFECT, ran("on-panic")],
      caught: 1,
    },
    {
      failure: "an emit whose capability app.caps lacks",
      shape: { emits: [{ effect: "save", args: ["draft"] }] },
      episodes: 1,
      beats: [ran("submit"), REFUSED, ran("on-panic")],
      caught: 1,
    },
    {
      failure: "the same emit under latest, which checks the capability at the emit",
      shape: { emits: [{ effect: "save", args: ["draft"] }], policy: { kind: "latest" as const } },
      episodes: 1,
      beats: [ran("submit"), REFUSED, ran("on-panic")],
      caught: 1,
    },
    {
      failure: "the same emit under queue, whose app.error reducers run in an episode of their own",
      shape: { emits: [{ effect: "save", args: ["draft"] }], policy: { kind: "queue" as const } },
      episodes: 2,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "save" },
        REFUSED,
        { kind: "effect-cancel", name: "save" },
        ran("on-panic"),
      ],
      caught: 1,
    },
    {
      failure:
        "the same emit under debounce, whose app.error reducers run in an episode of their own",
      shape: {
        emits: [{ effect: "save", args: ["draft"] }],
        policy: { kind: "debounce" as const, ms: 1 },
      },
      episodes: 2,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "save" },
        REFUSED,
        { kind: "effect-cancel", name: "save" },
        ran("on-panic"),
      ],
      caught: 1,
    },
    {
      failure: "an emit naming no effect, before the emit beside it goes out",
      shape: {
        emits: [
          { effect: "sve", args: [] },
          { effect: "tick", args: [] },
        ],
      },
      episodes: 1,
      beats: [
        ran("submit"),
        NO_EFFECT,
        ran("on-panic"),
        { kind: "effect-start", name: "tick" },
        { kind: "effect-end", name: "tick" },
        ran("ticked"),
      ],
      caught: 1,
    },
    {
      failure: "a panic in an effect's .ok reducer",
      shape: { emits: [{ effect: "tick", args: [] }], tickedPanics: true },
      episodes: 1,
      beats: [
        ran("submit"),
        { kind: "effect-start", name: "tick" },
        { kind: "effect-end", name: "tick" },
        REDUCER_PANIC("ticked"),
        ran("on-panic"),
      ],
      caught: 1,
    },
    {
      failure: "a reducer's panic, told to two app.error reducers in the order they are declared",
      shape: {
        panics: true,
        catchers: (seen: Seen[]) => [catcher("first", seen), catcher("second", seen)],
      },
      episodes: 1,
      beats: [REDUCER_PANIC("submit"), ran("first"), ran("second")],
      caught: 2,
    },
  ])("after $failure", async (row) => {
    const liveSeen: Seen[] = [];
    const { log, beats: recorded } = await recordClick(shaped(row.shape, liveSeen), row.episodes);
    expect(recorded).toEqual(row.beats);

    const replaySeen: Seen[] = [];
    const app = shaped(row.shape, replaySeen);
    const { report, events } = replayLog(app, log);

    expect(events.flatMap((ev) => eventBeat(ev) ?? [])).toEqual(recorded);
    expect(replaySeen).toEqual(liveSeen);
    expect(report.finalSlots.caught).toBe(row.caught);
    expect(report.finalSlots.last).not.toBe("-");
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
      beats: [REDUCER_PANIC("submit"), REDUCER_PANIC("r-apperror"), ran("second")],
    },
    {
      failure: "emits an effect the dispatcher refuses",
      catchers: (seen: Seen[]) => [catcher("on-panic", seen, [{ effect: "sve", args: [] }])],
      beats: [REDUCER_PANIC("submit"), ran("on-panic"), NO_EFFECT],
    },
  ])("does not tell app.error about an app.error reducer that $failure", async (row) => {
    const liveSeen: Seen[] = [];
    const shape = { panics: true, catchers: row.catchers };
    const { log, beats: recorded } = await recordClick(shaped(shape, liveSeen), 1);
    expect(recorded).toEqual(row.beats);

    const replaySeen: Seen[] = [];
    const { report, events } = replayLog(shaped(shape, replaySeen), log);

    expect(events.flatMap((ev) => eventBeat(ev) ?? [])).toEqual(recorded);
    expect(replaySeen).toEqual(liveSeen);
    expect(report.finalSlots.caught).toBe(1);
  });

  it("replays what an app.error reducer emitted, and the reducers its result runs", async () => {
    const shape = {
      panics: true,
      catchers: (seen: Seen[]) => [catcher("on-panic", seen, [{ effect: "tick", args: [] }])],
    };
    const { log, beats: recorded } = await recordClick(shaped(shape, []), 1);
    expect(recorded).toEqual([
      REDUCER_PANIC("submit"),
      ran("on-panic"),
      { kind: "effect-start", name: "tick" },
      { kind: "effect-end", name: "tick" },
      ran("ticked"),
    ]);

    const { report, events } = replayLog(shaped(shape, []), log);

    expect(events.flatMap((ev) => eventBeat(ev) ?? [])).toEqual(recorded);
    expect(report.finalSlots).toMatchObject({ caught: 1, ticks: 1 });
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

    const { report } = replayLog(app, log);

    expect(report.panics.map((p) => p.category)).toEqual(["bind"]);
    expect(seen).toEqual([]);
    expect(report.finalSlots.caught).toBe(0);
  });

  it("stops at an app.error reducer's step when the observer says so", async () => {
    const { log } = await recordClick(shaped({ panics: true }, []), 1);
    const app = shaped({ panics: true }, []);
    const seen: string[] = [];

    const report = replayEpisodes({
      app: {
        live: app.live,
        slots: app.slots,
        reducers: app.reducers,
        effects: app.effects,
        caps: app.caps,
      },
      episodes: log,
      mocks: {},
      observer: (ev) => {
        seen.push(ev.kind);
        return ev.kind === "reducer" ? "stop" : "continue";
      },
    });

    expect(seen).toEqual(["episode-start", "panic", "reducer"]);
    expect(report.stoppedAt).toBe(2);
  });
});
