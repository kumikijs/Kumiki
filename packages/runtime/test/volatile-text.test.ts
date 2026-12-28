import type { AppShape, Episode, EpisodeStep, MountedApp, ReducerSpec } from "@kumikijs/runtime";
import { createEpisodeLogger, mount } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { recordedRender } from "./helpers/bootstrap.ts";
import { captureConsole } from "./helpers/console.ts";
import { replayableApp, replayRecorded } from "./helpers/episode-apps.ts";

afterEach(() => vi.restoreAllMocks());

const HIDDEN = "[volatile]";

type Payload = { $event: Record<string, unknown> };

/** The text the field of `$event` holds. */
const typedIn = ($event: unknown): unknown => ($event as { value: unknown }).value;

/** A reducer `r` the test dispatches, whose body is `apply`. */
function reducer(apply: ReducerSpec["apply"]): ReducerSpec {
  return { name: "r", event: { kind: "ui", ev: "input" }, selector: { tile: "Field" }, apply };
}

/** An app with a `volatile` slot `secret`, an ordinary one `shown`, and an effect `send`. */
function appWith(apply: ReducerSpec["apply"], secret: unknown = ""): AppShape {
  return bareApp({
    slots: { secret: { value: secret, volatile: true }, shown: { value: "" } },
    effects: { send: { name: "send", cap: "", invoke: async () => ({ kind: "ok", value: null }) } },
    reducers: [reducer(apply)],
  });
}

/** The one episode a dispatch of `r` on `el` records in `app`. */
async function recorded(app: AppShape, el: Record<string, unknown> = {}): Promise<Episode> {
  const logger = createEpisodeLogger();
  const root = document.createElement("div");
  mount(app, root, { episodeLogger: logger });
  (app as MountedApp)._dispatch("r", el);
  await Promise.resolve();
  await new Promise((r) => setTimeout(r));
  const [ep, ...rest] = logger.list();
  if (!ep || rest.length > 0) throw new Error(`the dispatch recorded ${logger.list().length}`);
  return ep;
}

const argsIn = (ep: Episode) => stepOf(ep, "effect-start").args;
const eventOf = (ep: Episode) => (ep.trigger.payload as Payload).$event;

function stepOf<K extends EpisodeStep["kind"]>(
  ep: Episode,
  kind: K,
): Extract<EpisodeStep, { kind: K }> {
  const step = ep.steps.find((s) => s.kind === kind);
  if (!step) throw new Error(`the episode has no ${kind} step`);
  return step as Extract<EpisodeStep, { kind: K }>;
}

const send = (...args: unknown[]) => [{ effect: "send", args }];

describe("what an effect is given, in the log", () => {
  it.each<[string, unknown, ReducerSpec["apply"], unknown]>([
    [
      "a text a volatile slot holds",
      "hunter2",
      (live) => ({ slots: {}, emits: send({ user: "yui", password: live.secret }) }),
      { user: "yui", password: HIDDEN },
    ],
    [
      "one the reducer clears as it emits",
      "hunter2",
      (live) => ({ slots: { secret: "" }, emits: send(live.secret) }),
      HIDDEN,
    ],
    [
      "one the reducer writes as it emits",
      "",
      () => ({ slots: { secret: "hunter2" }, emits: send(["hunter2"]) }),
      [HIDDEN],
    ],
    [
      "one inside the slot's value",
      { login: { _tag: "Some", _0: "hunter2" } },
      () => ({ slots: {}, emits: send({ _tag: "Some", _0: "hunter2" }) }),
      { _tag: "Some", _0: HIDDEN },
    ],
    [
      "one the reducer puts in an ordinary slot too",
      "hunter2",
      (live) => ({ slots: { shown: live.secret }, emits: send(live.secret) }),
      HIDDEN,
    ],
    [
      "nothing for the empty text",
      "",
      () => ({ slots: {}, emits: send({ note: "" }) }),
      { note: "" },
    ],
    [
      "nothing for a text that only contains one",
      "hunter2",
      () => ({ slots: {}, emits: send("Bearer hunter2") }),
      "Bearer hunter2",
    ],
    [
      "nothing for a variant's name",
      { _tag: "Some", _0: "x" },
      () => ({ slots: {}, emits: send("Some") }),
      "Some",
    ],
  ])("hides %s", async (_, secret, apply, args) => {
    expect(argsIn(await recorded(appWith(apply, secret)))).toEqual(args);
  });

  it("is what the effect itself is given, untouched", async () => {
    const given: unknown[] = [];
    const app = appWith((live) => ({ slots: {}, emits: send({ password: live.secret }) }), "h2");
    Object.assign(app.effects, {
      send: {
        name: "send",
        cap: "",
        invoke: async (input: unknown) => {
          given.push(input);
          return { kind: "ok", value: null };
        },
      },
    });
    const ep = await recorded(app);
    expect(argsIn(ep)).toEqual({ password: HIDDEN });
    expect(given).toEqual([{ password: "h2" }]);
  });

  it("keeps a value that is no record or List as it is, and one that holds itself", async () => {
    const bytes = new Uint8Array([1, 2]);
    const self: Record<string, unknown> = { password: "hunter2", bytes };
    self.self = self;
    const ep = await recorded(appWith(() => ({ slots: {}, emits: send(self) }), "hunter2"));
    expect(argsIn(ep)).toMatchObject({ password: HIDDEN, bytes });
    expect(self.password).toBe("hunter2");
  });
});

describe("what a reducer ran on, in the log", () => {
  it("hides a text it wrote to a volatile slot, and no other one the slot held", async () => {
    const app = appWith(
      (_, { $event }) => ({ slots: { secret: typedIn($event) }, emits: [] }),
      "row-1",
    );
    const el = { id: "row-1", value: "hunter2" };
    const ep = await recorded(app, el);
    expect(eventOf(ep)).toEqual({ id: "row-1", value: HIDDEN });
    expect(el.value).toBe("hunter2");
  });

  it("hides a text the slot's refinement refused", async () => {
    const app = appWith((_, { $event }) => ({ slots: { secret: typedIn($event) }, emits: [] }));
    Object.assign(app.slots.secret as object, { refine: (v: unknown) => String(v).length > 7 });
    captureConsole("warn");
    expect(eventOf(await recorded(app, { value: "hunter2" }))).toEqual({ value: HIDDEN });
  });

  it("keeps one the reducer also wrote to an ordinary slot, which the log holds anyway", async () => {
    const app = appWith((_, { $event }) => {
      const value = typedIn($event);
      return { slots: { secret: value, shown: value }, emits: [] };
    });
    const ep = await recorded(app, { value: "yui" });
    expect(eventOf(ep)).toEqual({ value: "yui" });
    expect(stepOf(ep, "reducer")["slot-diffs"]).toEqual([
      { name: "shown", before: "", after: "yui" },
    ]);
  });

  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    [
      "the text of a password field",
      { type: "password", id: "pw", value: "hunter2" },
      { type: "password", id: "pw", value: HIDDEN },
    ],
    [
      "a key typed into one",
      { type: "password", id: "pw", key: "h", code: "KeyH" },
      { type: "password", id: "pw", key: HIDDEN, code: HIDDEN },
    ],
    [
      "not a key that types nothing",
      { type: "password", id: "pw", key: "Enter", code: "Enter" },
      { type: "password", id: "pw", key: "Enter", code: "Enter" },
    ],
    [
      "not the text of another field",
      { type: "text", id: "name", value: "yui" },
      { type: "text", id: "name", value: "yui" },
    ],
  ])("hides, whatever the reducer does with it, %s", async (_, el, logged) => {
    const ep = await recorded(
      appWith(() => ({ slots: {}, emits: [] })),
      el,
    );
    expect(ep.trigger.payload).toEqual({ $el: logged, $event: logged });
  });

  it("hides the text of a field that shows what a volatile slot holds", async () => {
    const ep = await recorded(
      appWith(() => ({ slots: {}, emits: [] }), "hunter2"),
      { type: "text", id: "pin", value: "hunter2" },
    );
    expect(eventOf(ep).value).toBe(HIDDEN);
  });

  it("hides the text of a password field a reducer panicked on", async () => {
    const app = appWith(() => {
      throw new Error("boom");
    });
    captureConsole("error");
    const ep = await recorded(app, { type: "password", value: "hunter2" });
    expect(ep.status).toBe("panic");
    expect(eventOf(ep).value).toBe(HIDDEN);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["the member of a Set", { "room-1": true }, "room-1"],
    ["the key of a Map", { "room-1": 1 }, "room-1"],
    ["the member of a Set in a record", { rooms: { "room-1": true } }, "room-1"],
    ["nothing for another text", { "room-2": true }, HIDDEN],
  ])("keeps one the reducer also wrote to an ordinary slot as %s", async (_, shown, logged) => {
    const app = appWith((_live, { $event }) => ({
      slots: { secret: typedIn($event), shown },
      emits: [],
    }));
    expect(eventOf(await recorded(app, { value: "room-1" }))).toEqual({ value: logged });
  });

  it.each([
    "Dead",
    "Process",
    "Unidentified",
  ])("hides what a %s key typed into a password field, which its code says", async (key) => {
    const app = appWith(() => ({ slots: {}, emits: [] }));
    const ep = await recorded(app, { type: "password", key, code: "KeyH" });
    expect(eventOf(ep)).toEqual({ type: "password", key: HIDDEN, code: HIDDEN });
  });

  it("hides, in an effect's answer, the text a reducer moved to a volatile slot", async () => {
    const app = appWith(() => ({ slots: {}, emits: send("in") }));
    Object.assign(app.effects.send as object, {
      invoke: async () => ({ kind: "ok", value: { token: "t-1", name: "Yui" } }),
    });
    app.reducers.push({
      name: "sent",
      event: { kind: "effect", effect: "send", outcome: "ok" },
      apply: (_, { $1 }) => {
        const { token, name } = $1 as { token: string; name: string };
        return { slots: { secret: token, shown: name }, emits: [] };
      },
    });
    expect(stepOf(await recorded(app), "effect-end").value).toEqual({ token: HIDDEN, name: "Yui" });
  });
});

describe("what a reducer that panicked ran on, in the log", () => {
  /** What the server answers `send` with, and what `sent`, which `takes` it into `secret`, panics on. */
  const ANSWER = { token: "t-1", name: "Yui" };

  function answeredApp(takes: boolean): AppShape {
    const app = appWith(() => ({ slots: {}, emits: send("in") }), "held");
    Object.assign(app.effects.send as object, {
      invoke: async () => ({ kind: "ok", value: ANSWER }),
    });
    app.reducers.push({
      name: "sent",
      event: { kind: "effect", effect: "send", outcome: "ok" },
      ...(takes ? { takesVolatile: true } : {}),
      apply: () => {
        throw new Error("boom");
      },
    });
    return app;
  }

  it.each([
    [true, { token: HIDDEN, name: HIDDEN }],
    [false, ANSWER],
  ])("hides an effect's answer where the reducer takes something of it: %s", async (takes, logged) => {
    captureConsole("error");
    expect(stepOf(await recorded(answeredApp(takes)), "effect-end").value).toEqual(logged);
  });

  it("hides them from the episode a server keeps too", async () => {
    captureConsole("error");
    const app = answeredApp(true);
    app.init = [{ effect: "send", args: ["held"] }];
    const { recorded: kept } = await recordedRender(app);
    expect(kept.status).toBe("panic");
    expect(stepOf(kept, "effect-end").value).toEqual({ token: HIDDEN, name: HIDDEN });
    expect(stepOf(kept, "effect-start").args).toBe(HIDDEN);
  });

  it("hides what the event says of the tile, and not which tile it is", async () => {
    captureConsole("error");
    const app = appWith(() => {
      throw new Error("boom");
    });
    Object.assign(app.reducers[0] as object, { takesVolatile: true });
    const ep = await recorded(app, { id: "pay", type: "button", code: "4711" });
    expect(eventOf(ep)).toEqual({ id: "pay", type: "button", code: HIDDEN });
  });

  it("hides what a volatile slot held where an effect of the episode was given it", async () => {
    captureConsole("error");
    const app = answeredApp(false);
    Object.assign(app.reducers[0] as object, {
      apply: () => ({ slots: {}, emits: send({ password: "held" }) }),
    });
    expect(argsIn(await recorded(app))).toEqual({ password: HIDDEN });
  });
});

describe("the bootstrap episode a server keeps", () => {
  it("hides them too, where the page is served what a deferred effect runs on", async () => {
    const app = bareApp({
      slots: { secret: { value: "", volatile: true } },
      effects: {
        load: { name: "load", cap: "", invoke: async () => ({ kind: "ok", value: "t-1" }) },
      },
      init: [{ effect: "load", args: [] }],
      reducers: [
        {
          name: "loaded",
          event: { kind: "effect", effect: "load", outcome: "ok" },
          apply: (_, { $1 }) => ({
            slots: { secret: $1 },
            emits: [{ effect: "log", args: [{ token: $1 }] }],
          }),
        },
      ],
      caps: ["log.write"],
    });
    const { rendered, recorded: kept } = await recordedRender(app);
    expect(stepOf(kept, "effect-end").value).toBe(HIDDEN);
    expect(kept.deferred).toEqual([{ effect: "log", args: [{ token: HIDDEN }] }]);
    expect(rendered.snapshot.bootstrap.deferred).toEqual([
      { effect: "log", args: [{ token: "t-1" }], volatile: ["t-1"] },
    ]);
  });
});

describe("a replay of a log that hides a text", () => {
  /** An app whose reducer keeps what is typed in `secret`, which `refine` judges, and says so. */
  function judging(refine: (text: string) => boolean): AppShape {
    const app = appWith((_live, { $event }) => ({
      slots: { secret: typedIn($event), shown: "kept" },
      emits: [],
    }));
    Object.assign(app.slots.secret as object, { refine: (v: unknown) => refine(String(v)) });
    return app;
  }

  it.each([
    { takes: "is longer than 11", refine: (t: string) => t.length > 11, typed: "correct horse" },
    { takes: "is longer than 7", refine: (t: string) => t.length > 7, typed: "horse" },
    { takes: "is 4 digits", refine: (t: string) => /^[0-9]{4}$/.test(t), typed: "4711" },
    { takes: "is no marker", refine: (t: string) => !t.startsWith("["), typed: "horse" },
  ])("follows what the run's refinement, which takes a text that $takes, said of $typed", async ({
    refine,
    typed,
  }) => {
    captureConsole("error");
    const ep = await recorded(judging(refine), { value: typed });
    expect(eventOf(ep).value).toBe(HIDDEN);
    const taken = refine(typed);
    expect("refused" in stepOf(ep, "reducer")).toBe(!taken);
    const { report, events } = replayRecorded(replayableApp(judging(refine)), [ep]);
    expect(report.finalSlots.shown).toBe(taken ? "kept" : "");
    expect(events.filter((ev) => ev.kind === "reducer" && ev.refused)).toHaveLength(taken ? 0 : 1);
  });

  it("judges the writes that hold no hidden text by the program it replays against", async () => {
    captureConsole("error");
    const takesAny = judging(() => true);
    const ep = await recorded(takesAny, { value: "horse" });
    const now = judging(() => true);
    Object.assign(now.slots.shown as object, { refine: (v: unknown) => v !== "kept" });
    expect(replayRecorded(replayableApp(now), [ep]).report.finalSlots.shown).toBe("");
  });

  it("answers an emit whose text the log hides, whatever the replay gives in its place", async () => {
    const build = () => {
      const app = appWith((live) => ({
        slots: {},
        emits: [
          { effect: "send", args: [{ to: "a", password: live.secret }] },
          { effect: "send", args: [{ to: "b", password: live.secret }] },
        ],
      }));
      app.reducers.push({
        name: "sent",
        event: { kind: "effect", effect: "send", outcome: "ok" },
        apply: (live, { $1 }) => ({ slots: { shown: `${live.shown}${$1}` }, emits: [] }),
      });
      return app;
    };
    const live = build();
    Object.assign(live.slots.secret as object, { value: "hunter2" });
    Object.assign(live.effects.send as object, {
      invoke: async (input: { to: string }) => ({ kind: "ok", value: `to ${input.to};` }),
    });
    const ep = await recorded(live);
    expect(JSON.stringify(ep)).not.toContain("hunter2");

    const { report } = replayRecorded(replayableApp(build()), [ep], {
      send: { policy: "from-log" },
    });
    expect(report.finalSlots).toMatchObject({ secret: "", shown: "to a;to b;" });
  });
});
