import type { AppShape, EmitSpec, EpisodeLogger, MountedApp } from "@kumikijs/runtime";
import { createEpisodeLogger } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, keylessEffect } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { mountLogged, SINK_DOWN, throwingLogger } from "./helpers/episode-apps.ts";
import { thrownBy } from "./helpers/thrown.ts";

const NO_KEY = new Error("no key for note");

type Seen = { appErrors: unknown[] };

/**
 * `commit` counts clicks in `clicks` and emits `emits`, `beat` counts ticks in `beats`, and
 * `seeOnline` counts `online` events in `onlines`. `send` launches `load`. `other` is a click that
 * does nothing, to show the episodes after a throw still open and commit. `app.error` notes each
 * `PanicInfo` in `seen`.
 */
function openApp(emits: EmitSpec[] = []): { app: AppShape; seen: Seen } {
  const seen: Seen = { appErrors: [] };
  const count = (slot: string) => (live: Record<string, unknown>) => ({
    slots: { [slot]: (live[slot] as number) + 1 },
    emits: [],
  });
  const app = bareApp({
    slots: { clicks: { value: 0 }, beats: { value: 0 }, onlines: { value: 0 } },
    effects: {
      load: { name: "load", cap: "", invoke: async () => ({ kind: "ok", value: null }) },
      save: keylessEffect("save", () => NO_KEY),
    },
    reducers: [
      {
        name: "commit",
        event: { kind: "ui", ev: "click" },
        apply: (live) => ({ slots: { clicks: (live.clicks as number) + 1 }, emits }),
      },
      {
        name: "other",
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: {}, emits: [] }),
      },
      {
        name: "beat",
        event: { kind: "timer", intervalMs: 10, name: "beat" },
        apply: count("beats"),
      },
      {
        name: "seeOnline",
        event: { kind: "lifecycle", name: "app.online" },
        apply: count("onlines"),
      },
      {
        name: "send",
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: {}, emits: [{ effect: "load", args: [null] }] }),
      },
      {
        name: "onError",
        event: { kind: "lifecycle", name: "app.error" },
        apply: (_live, payload) => {
          seen.appErrors.push(payload.$event);
          return { slots: {}, emits: [] };
        },
      },
    ],
    root: () => ({ kind: "text", text: `clicks=${String((app as MountedApp).live?.clicks)}` }),
  });
  return { app, seen };
}

type Mounted = ReturnType<typeof mountLogged> & {
  app: AppShape;
  seen: Seen;
  handed: string[];
  /** How many times the runtime has closed an episode. */
  closes: () => number;
};

/**
 * Mount `openApp` under a logger whose `beginTrigger` throws once, for the trigger whose target is
 * `target`: after it has opened the episode, or with `before`, in place of opening it. `handed` is
 * each episode's trigger target as `onEpisode` is handed it, and `closes` counts `endTrigger`
 * calls. The built-in logger's `onCommit`
 * throws once, for `send`'s episode, so a request's result can report a throw outside any episode.
 */
function mountOpening(target: string, before: boolean, emits: EmitSpec[] = []): Mounted {
  const { app, seen } = openApp(emits);
  const handed: string[] = [];
  let commitThrown = false;
  const base = createEpisodeLogger({
    onEpisode: (ep) => handed.push(String(ep.trigger.target)),
    onCommit: (ep) => {
      if (commitThrown || ep.trigger.target !== "send") return;
      commitThrown = true;
      throw new Error("commit hook failed");
    },
  });
  let opened = false;
  const throwing = throwingLogger(
    "beginTrigger",
    (t) => {
      if (opened || t.target !== target) return false;
      opened = true;
      return true;
    },
    { before, logger: base },
  );
  let closes = 0;
  const logger: EpisodeLogger = {
    ...throwing,
    endTrigger: () => {
      closes++;
      throwing.endTrigger();
    },
  };
  const mounted = mountLogged(app, logger);
  onTestFinished(mounted.dispose);
  return { ...mounted, app, seen, handed, closes: () => closes };
}

const live = (app: AppShape, slot: string): unknown => (app as MountedApp).live?.[slot];
const messageOf = (e: unknown): unknown => (e as { message?: unknown }).message;

type Trigger = [
  what: string,
  target: string,
  /** Run the trigger, and return what it threw to whatever ran it. */
  drive: (m: Mounted) => Promise<unknown>,
  /** Whether the reducer the trigger runs ran. */
  ran: (m: Mounted) => boolean,
];

const TRIGGERS: Trigger[] = [
  [
    "a click",
    "commit",
    async (m) => thrownBy(() => m.dispatch("commit", {})),
    (m) => live(m.app, "clicks") === 1,
  ],
  [
    "a timer tick",
    "beat",
    async () => {
      try {
        await vi.advanceTimersByTimeAsync(10);
      } catch (e) {
        return e;
      }
      return undefined;
    },
    (m) => live(m.app, "beats") === 1,
  ],
  [
    "a window event's lifecycle reducer",
    "app.online",
    async () => thrownBy(() => window.dispatchEvent(new Event("online"))),
    (m) => live(m.app, "onlines") === 1,
  ],
];

let errors: string[];
beforeEach(() => {
  vi.useFakeTimers();
  errors = captureConsole("error");
  captureConsole("warn");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each<[string, boolean]>([
  ["after it opened the episode", false],
  ["before it opened one", true],
])("an episode logger that throws as a reducer's episode opens, %s", (_, before) => {
  it.each(
    TRIGGERS,
  )("still runs the reducer %s runs, then hands the throw to whatever ran it", async (_, target, drive, ran) => {
    const m = mountOpening(target, before);
    const thrown = await drive(m);
    expect(ran(m)).toBe(true);
    expect(thrown).toBeInstanceOf(Error);
    expect(messageOf(thrown)).toBe(SINK_DOWN);
  });

  it.each(
    TRIGGERS,
  )("leaves no episode open after %s, so the next click's episode commits", async (_, target, drive) => {
    const m = mountOpening(target, before);
    const closed = m.closes();
    await drive(m);
    expect(m.logger.hasOpenEpisode()).toBe(false);
    // It closes the episode the logger opened, and none when the logger opened none.
    expect(m.closes() - closed).toBe(before ? 0 : 1);
    expect(thrownBy(() => m.dispatch("other", {}))).toBeUndefined();
    expect(m.handed.at(-1)).toBe("other");
    // The episode it opened before it threw closes with the reducer's run, and commits.
    expect(m.handed.includes(target)).toBe(!before);
  });

  it("hands its throw on before what the reducer's steps threw", () => {
    const m = mountOpening("commit", before, [{ effect: "save", args: ["note"] }]);
    const thrown = thrownBy(() => m.dispatch("commit", {}));
    expect(live(m.app, "clicks")).toBe(1);
    expect(thrown).toBeInstanceOf(AggregateError);
    expect(messageOf(thrown)).toBe(
      `2 throws after reducer "commit": ${SINK_DOWN}; ${NO_KEY.message}`,
    );
  });

  it("still runs an app.error reducer that reports a throw outside any episode, and reports the throw as that reducer's own", async () => {
    const m = mountOpening("app.error", before);
    m.dispatch("send", {});
    await vi.advanceTimersByTimeAsync(0);
    expect(m.seen.appErrors).toEqual([
      expect.objectContaining({ message: "commit hook failed", category: "effect" }),
    ]);
    expect(
      errors.filter((line) => line.includes('reducer "onError"') && line.includes(SINK_DOWN)),
    ).toHaveLength(1);
    expect(m.logger.hasOpenEpisode()).toBe(false);
    // The report lands on the episode the logger opened, after the reducer ran.
    const reported = m.logger.list().filter((ep) => ep.trigger.target === "app.error");
    expect(reported.map((ep) => ep.steps.map((step) => step.kind))).toEqual(
      before ? [] : [["reducer", "panic"]],
    );
    m.dispatch("other", {});
    expect(m.handed.at(-1)).toBe("other");
  });
});
