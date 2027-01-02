import type {
  AppShape,
  CapabilityProvider,
  EffectSpec,
  EmitSpec,
  Episode,
  EpisodeLogEntry,
  EpisodeMockPolicy,
  ReducerSpec,
  ReplayEvent,
} from "@kumikijs/runtime";
import { createEpisodeLogger, httpRenewal, hydrate } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bootstrapOf, httpEffect, httpError, recordedRender } from "./helpers/bootstrap.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
  recordedLabels,
  replayableApp,
  replayedLabels,
  replayInto,
  replayRecorded,
} from "./helpers/episode-apps.ts";

/**
 * An `http.get` provider answering each request `v:<input>#<n>`, `n` counting the requests made
 * with that input, so two answers to one input differ.
 */
function counting(): CapabilityProvider {
  const asked = new Map<unknown, number>();
  return async (input) => {
    const n = (asked.get(input) ?? 0) + 1;
    asked.set(input, n);
    return { kind: "ok", value: `v:${String(input)}#${n}` };
  };
}

/** A reducer on `effect`'s `.ok` writing what `write` makes of `$1` and `$2` to `slot`. */
function onOk(
  name: string,
  effect: string,
  slot: string,
  write: ($1: unknown, $2: unknown, live: Record<string, unknown>) => unknown = ($1) => $1,
  emits: EmitSpec[] = [],
): ReducerSpec {
  return {
    name,
    event: { kind: "effect", effect, outcome: "ok" },
    apply: (live, p) => ({ slots: { [slot]: write(p.$1, p.$2, live) }, emits }),
  };
}

/** An app asking for `init` at start, with `quote` and `user` effects and `reducers`. */
function initApp(init: AppShape["init"], reducers: ReducerSpec[]): Partial<AppShape> {
  return {
    slots: {
      quote: { value: "-" },
      quoted: { value: false },
      user: { value: "-" },
      seen: { value: "" },
    },
    caps: ["http.get"],
    effects: { quote: httpEffect("quote"), user: httpEffect("user") },
    init,
    reducers,
  };
}

const showQuote = onOk("showQuote", "quote", "quote");
const showUser = onOk("showUser", "user", "user");
/** Appends `<$2>=<$1>;` to `seen`, so the slot keeps every result in the order it came. */
const collect = onOk(
  "collect",
  "quote",
  "seen",
  ($1, $2, live) => `${String(live.seen)}${String($2)}=${String($1)};`,
);

describe("an `ssr.hydrate` bootstrap's `app.init` results", () => {
  it.each<{
    given: string;
    init: AppShape["init"];
    reducers: ReducerSpec[];
    provider?: CapabilityProvider;
    replayed: string[];
    slots: Record<string, unknown>;
  }>([
    {
      given: "a result two reducers are declared on",
      init: [{ effect: "quote", args: ["today"] }],
      reducers: [showQuote, onOk("markQuoted", "quote", "quoted", () => true)],
      replayed: ["reducer showQuote", "reducer markQuoted"],
      slots: { quote: "v:today#1", quoted: true },
    },
    {
      given: "two `app.init` effects",
      init: [
        { effect: "quote", args: ["today"] },
        { effect: "user", args: ["me"] },
      ],
      reducers: [showQuote, onOk("showUser", "user", "user")],
      replayed: ["reducer showQuote", "reducer showUser"],
      slots: { quote: "v:today#1", user: "v:me#1" },
    },
    {
      given: "a reducer reading the emit's input as `$2`",
      init: [{ effect: "quote", args: ["today"] }],
      reducers: [onOk("quoteFor", "quote", "quote", ($1, $2) => `${String($1)} for ${String($2)}`)],
      replayed: ["reducer quoteFor"],
      slots: { quote: "v:today#1 for today" },
    },
    {
      given: "two `app.init` emits of one effect",
      init: [
        { effect: "quote", args: ["a"] },
        { effect: "quote", args: ["b"] },
      ],
      reducers: [collect],
      replayed: ["reducer collect", "reducer collect"],
      slots: { seen: "a=v:a#1;b=v:b#1;" },
    },
    {
      given: "two `app.init` emits of one effect that settle in the other order",
      init: [
        { effect: "quote", args: ["a"] },
        { effect: "quote", args: ["b"] },
      ],
      reducers: [collect],
      provider: async (input) => {
        if (input === "a") await new Promise((resolve) => setTimeout(resolve, 5));
        return { kind: "ok", value: `v:${String(input)}` };
      },
      replayed: ["reducer collect", "reducer collect"],
      slots: { seen: "b=v:b;a=v:a;" },
    },
  ])("replays every reducer each reached, given $given", async ({
    init,
    reducers,
    provider,
    replayed,
    slots,
  }) => {
    const build = () => initApp(init, reducers);
    const recorded = await bootstrapOf(build, provider ?? counting());
    expect(recorded.slots).toMatchObject(slots);
    expect(recordedLabels([recorded.episode])[0]?.filter((l) => l.startsWith("reducer "))).toEqual(
      replayed,
    );

    const { report, events } = replayRecorded(replayableApp(build()), [recorded.episode]);
    expect(report.entryResultsMissing).toEqual([]);
    expect(report.initResultsMissing).toEqual([]);
    expect(report.initResultsNotReplayed).toEqual([]);
    expect(report.panics).toEqual([]);
    expect(report.unhandledErrors).toEqual([]);
    expect(replayedLabels(events)).toEqual([replayed]);
    expect(report.finalSlots).toEqual(recorded.slots);
  });

  it("replays them in the order the log recorded the results, not the emits", async () => {
    const appendUser = onOk(
      "appendUser",
      "user",
      "seen",
      ($1, $2, live) => `${String(live.seen)}${String($2)}=${String($1)};`,
    );
    const build = () =>
      initApp(
        [
          { effect: "quote", args: ["a"] },
          { effect: "user", args: ["me"] },
        ],
        [collect, appendUser],
      );
    const quoteLast: CapabilityProvider = async (input) => {
      if (input === "a") await new Promise((resolve) => setTimeout(resolve, 5));
      return { kind: "ok", value: `v:${String(input)}` };
    };
    const recorded = await bootstrapOf(build, quoteLast);
    expect(recorded.slots).toMatchObject({ seen: "me=v:me;a=v:a;" });

    const { report, events } = replayRecorded(replayableApp(build()), [recorded.episode]);
    expect(replayedLabels(events)).toEqual([["reducer appendUser", "reducer collect"]]);
    expect(report.finalSlots).toEqual(recorded.slots);
  });

  it("spends each one, so a `from-log` re-emit with the same input gets its own result", async () => {
    const appendUser = onOk(
      "appendUser",
      "user",
      "seen",
      ($1, $2, live) => `${String(live.seen)}${String($2)}=${String($1)};`,
    );
    const build = () =>
      initApp(
        [
          { effect: "quote", args: ["a"] },
          { effect: "user", args: ["me"] },
        ],
        [
          onOk("showQuote", "quote", "quote", ($1) => $1, [{ effect: "user", args: ["me"] }]),
          appendUser,
        ],
      );
    const recorded = await bootstrapOf(build, counting());
    expect(recorded.slots).toMatchObject({ seen: "me=v:me#1;me=v:me#2;" });

    const { report, events } = replayRecorded(replayableApp(build()), [recorded.episode], {
      user: { policy: "from-log" },
    });
    expect(report.fromLogResultsMissing).toEqual([]);
    expect(replayedLabels(events)).toEqual([
      [
        "reducer showQuote",
        "effect-start user",
        "effect-end user",
        "reducer appendUser",
        "reducer appendUser",
      ],
    ]);
    expect(report.finalSlots).toEqual(recorded.slots);
  });

  it("hands each the result the log recorded, whatever the test mocks its effect with", async () => {
    const build = () =>
      initApp(
        [
          { effect: "quote", args: ["a"] },
          { effect: "user", args: ["me"] },
        ],
        [collect, onOk("showUser", "user", "user", ($1) => $1, [{ effect: "quote", args: ["b"] }])],
      );
    const recorded = await bootstrapOf(build, counting());
    const mocks: Record<string, EpisodeMockPolicy> = {
      quote: { policy: "fixed", outcome: "ok", value: "mocked" },
      user: { policy: "fixed", outcome: "ok", value: "mocked" },
    };

    const { report } = replayRecorded(replayableApp(build()), [recorded.episode], mocks);
    expect(report.finalSlots).toMatchObject({ seen: "a=v:a#1;b=mocked;", user: "v:me#1" });
  });

  it("goes to the reducer `app.http` names for its status after the effect's own `.err` reducers", async () => {
    const meFailed: ReducerSpec = {
      name: "meFailed",
      event: { kind: "effect", effect: "user", outcome: "err" },
      apply: (_live, p) => ({
        slots: { user: `failed ${(p.$1 as { status: number }).status}` },
        emits: [],
      }),
    };
    const signedOut: ReducerSpec = {
      name: "signedOut",
      event: { kind: "lifecycle", name: "app.http-401" },
      apply: (live) => ({ slots: { user: `${String(live.user)}, signed out` }, emits: [] }),
    };
    const build = () => ({
      ...initApp([{ effect: "user", args: ["me"] }], [meFailed, signedOut]),
      http: { on401: "signedOut" },
    });
    const recorded = await bootstrapOf(build, async () => ({ kind: "err", value: httpError(401) }));
    expect(recorded.slots).toMatchObject({ user: "failed 401, signed out" });

    const { report, events } = replayRecorded(replayableApp(build()), [recorded.episode]);
    expect(replayedLabels(events)).toEqual([["reducer meFailed", "reducer signedOut"]]);
    expect(report.finalSlots).toEqual(recorded.slots);
  });

  it.each<{ given: string; before?: Step[]; answers: Partial<Step>; seen: string }>([
    { given: "names the emit each answers", answers: { answers: 1 }, seen: "b=v:b;a=v:a;" },
    {
      given: "names the emit each answers, after a result with no `effect-start`",
      before: [end("quote", "v:x")],
      answers: { answers: 1 },
      seen: "b=v:b;a=v:a;",
    },
    {
      given: "names none, as an older one does, by the earliest emit still waiting",
      answers: {},
      seen: "a=v:b;b=v:a;",
    },
  ])("pairs results that came out of start order with their emits when the log $given", ({
    before = [],
    answers,
    seen,
  }) => {
    const { report } = replayBootstrap(
      [
        ...before,
        start("quote", "a"),
        start("quote", "b"),
        { ...end("quote", "v:b"), ...answers } as Step,
        red("collect"),
        end("quote", "v:a"),
        red("collect"),
      ],
      [collect],
    );
    expect(report.finalSlots).toMatchObject({ seen });
  });

  it("runs every reducer they reached when the first of them panicked", async () => {
    const panicky: ReducerSpec = {
      name: "panicky",
      event: { kind: "effect", effect: "quote", outcome: "ok" },
      apply: () => {
        throw new Error("no quote today");
      },
    };
    const build = () =>
      initApp(
        [
          { effect: "quote", args: ["today"] },
          { effect: "user", args: ["me"] },
        ],
        [panicky, onOk("markQuoted", "quote", "quoted", () => true), showUser],
      );
    const recorded = await bootstrapOf(build, counting());
    const ran = ["panic", "reducer markQuoted", "reducer showUser"];
    expect(recordedLabels([recorded.episode])[0]?.filter((l) => !l.startsWith("effect-"))).toEqual(
      ran,
    );

    const { report, events } = replayRecorded(replayableApp(build()), [recorded.episode]);
    expect(replayedLabels(events)).toEqual([ran]);
    expect(report.finalSlots).toEqual(recorded.slots);
  });

  it.each<{ given: string; init: AppShape["init"]; reducers: ReducerSpec[]; replayed: string[] }>([
    {
      given: "beside a result a reducer took",
      init: [
        { effect: "user", args: ["me"] },
        { effect: "quote", args: ["today"] },
      ],
      reducers: [showUser],
      replayed: ["reducer showUser"],
    },
    {
      given: "alone, so the bootstrap ran no reducer",
      init: [{ effect: "quote", args: ["today"] }],
      reducers: [],
      replayed: [],
    },
  ])("reports an `err` no reducer took as unhandled, $given", async ({
    init,
    reducers,
    replayed,
  }) => {
    const build = () => initApp(init, reducers);
    const quoteFails: CapabilityProvider = async (input) =>
      input === "today"
        ? { kind: "err", value: httpError(500) }
        : { kind: "ok", value: `v:${String(input)}` };
    const recorded = await bootstrapOf(build, quoteFails);

    const { report, events } = replayRecorded(replayableApp(build()), [recorded.episode]);
    expect(report.unhandledErrors).toEqual([{ episodeId: recorded.episode.id, effect: "quote" }]);
    expect(replayedLabels(events)).toEqual([replayed]);
    expect(report.finalSlots).toEqual(recorded.slots);
  });

  it("reports an `err` no reducer took when replay runs the entry reducer alone too", () => {
    const { report } = replayBootstrap(
      [start("quote", "today"), fail("quote", "down"), end("user", "Yui"), red("showUser")],
      [showUser],
    );
    expect(report.unhandledErrors).toEqual([{ episodeId: "ep_boot", effect: "quote" }]);
  });

  it.each<{ given: string; steps: Step[]; replayed: string[] }>([
    {
      given: "beside the entry reducer's",
      steps: [
        start("user", "me"),
        start("quote", "today"),
        end("quote", "Stay curious"),
        red("showQuote"),
      ],
      replayed: ["reducer showQuote"],
    },
    { given: "with no reducer step after it", steps: [start("user", "me")], replayed: [] },
  ])("reports an `app.init` emit the log recorded no result for, $given", ({ steps, replayed }) => {
    const { report, events } = replayBootstrap(steps, [showQuote, showUser]);
    expect(events[0]).toMatchObject({ kind: "episode-start", initResultsMissing: ["user"] });
    expect(report.initResultsMissing).toEqual([{ episodeId: "ep_boot", effect: "user" }]);
    expect(replayedLabels(events)).toEqual([replayed]);
  });

  it.each<FallbackRow & { initResultsMissing: string[] }>([
    {
      given: "the log lost its result",
      steps: [start("quote", "today"), red("showQuote")],
      reducers: [showQuote],
      replayed: ["reducer showQuote"],
      slots: { quote: undefined },
      initResultsMissing: ["quote"],
      notReplayed: [],
    },
    {
      given: "the program now declares it on another effect's result",
      steps: [
        start("quote", "today"),
        start("user", "me"),
        end("quote", "Stay curious"),
        red("showQuote"),
        end("user", "Yui"),
      ],
      reducers: [onOk("showQuote", "user", "quote")],
      replayed: ["reducer showQuote"],
      slots: { quote: undefined },
      initResultsMissing: [],
      notReplayed: ["user.ok"],
    },
    {
      given: "the log lost its result, and it emits another `app.init` effect",
      steps: [start("quote", "today"), start("user", "me"), end("user", "Yui"), red("showQuote")],
      reducers: [asksForUser, showUser],
      mocks: userFromLog,
      replayed: ["reducer showQuote", "effect-start user", "effect-end user", "reducer showUser"],
      slots: { quote: undefined, user: "Yui" },
      initResultsMissing: ["quote"],
      notReplayed: [],
    },
  ])("still runs the entry reducer alone, on no result, and reports it, when $given", (row) => {
    const { report } = replayFallback(row);
    expect(report.entryResultsMissing).toEqual([{ episodeId: "ep_boot", reducer: "showQuote" }]);
    expect(report.initResultsMissing).toEqual(
      row.initResultsMissing.map((effect) => ({ episodeId: "ep_boot", effect })),
    );
  });

  it.each<FallbackRow>([
    {
      given: "records no `effect-start`",
      steps: [end("quote", "Stay curious"), end("user", "Yui"), red("showQuote")],
      reducers: [showQuote, showUser],
      replayed: ["reducer showQuote"],
      slots: { quote: "Stay curious", user: "-" },
      notReplayed: [],
    },
    {
      given: "records no `effect-start` for the entry's result",
      steps: [
        start("user", "me"),
        end("user", "Yui"),
        end("quote", "Stay curious"),
        red("showQuote"),
      ],
      reducers: [showQuote, showUser],
      replayed: ["reducer showQuote"],
      slots: { quote: "Stay curious", user: "-" },
      notReplayed: ["user.ok"],
    },
    {
      given:
        "records no `effect-start` for the entry's result, which emits another `app.init` effect",
      steps: [
        start("user", "me"),
        end("user", "Yui"),
        end("quote", "Stay curious"),
        red("showQuote"),
      ],
      reducers: [asksForUser, showUser],
      mocks: userFromLog,
      replayed: ["reducer showQuote", "effect-start user", "effect-end user", "reducer showUser"],
      slots: { quote: "Stay curious", user: "Yui" },
      notReplayed: [],
    },
    {
      given: "records an `effect-start` for an earlier result of the entry's effect only",
      steps: [start("quote", "a"), end("quote", "X"), end("quote", "Y"), red("showQuote")],
      reducers: [showQuote, showUser],
      replayed: ["reducer showQuote"],
      slots: { quote: "Y", user: "-" },
      notReplayed: ["quote.ok"],
    },
  ])("replays from the entry reducer alone, on its recorded result, when the log $given", (row) => {
    const { report } = replayFallback(row);
    expect(report.entryResultsMissing).toEqual([]);
    expect(report.initResultsMissing).toEqual([]);
  });
});

describe("an effect on the page that an `ssr.hydrate` bootstrap's reducer emits", () => {
  const entry = { level: "info", message: "quoted", data: {} };
  /** The app's own effect on `log.write`, as the compiler writes one. */
  const note: EffectSpec = {
    name: "note",
    cap: "log.write",
    invoke: async (input, caps, signal, item) =>
      caps.provider("log.write")?.(input, caps, signal, item) ?? {
        kind: "err",
        value: "no provider",
      },
  };
  const logging = (caps: string[], effect = "log"): AppShape => {
    const app = initApp(
      [{ effect: "quote", args: ["a"] }],
      [
        onOk("showQuote", "quote", "quote", ($1) => $1, [{ effect, args: [entry] }]),
        onOk("wasLogged", effect, "seen", (_$1, _$2, live) => `${String(live.seen)}logged;`),
      ],
    );
    return replayableApp({
      ...app,
      effects: { ...app.effects, note },
      caps: ["http.get", ...caps],
    });
  };

  afterEach(() => vi.restoreAllMocks());

  /** The `count` episodes a page hydrating the server's render of `app` comes to hold. */
  async function recordHydrated(app: AppShape, count: number): Promise<Episode[]> {
    const { rendered, recorded } = await recordedRender(app, {
      providers: { "http.get": counting() },
    });
    delete app.live;
    const root = freshRoot();
    const page = hydrate(
      app,
      root,
      { ...rendered, bootstrapEpisode: recorded },
      { episodeLogger: createEpisodeLogger() },
    );
    onTestFinished(() => {
      page.dispose();
      root.remove();
    });
    await vi.waitFor(() => expect(page.episodes()).toHaveLength(count));
    return page.episodes();
  }

  it.each<{ given: string; mocks: Record<string, EpisodeMockPolicy> }>([
    { given: "no mock", mocks: {} },
    { given: "`from-log`", mocks: { log: { policy: "from-log" } } },
    { given: "`ignore`", mocks: { log: { policy: "ignore" } } },
    {
      given: "a fixed result",
      mocks: { log: { policy: "fixed", outcome: "ok", value: undefined } },
    },
  ])("is left to the episode its result opened, under $given", async ({ mocks }) => {
    const recorded = await recordHydrated(logging(["log.write"]), 2);
    expect(recordedLabels(recorded)).toEqual([
      ["effect-start quote", "effect-end quote", "reducer showQuote"],
      ["reducer wasLogged"],
    ]);
    const app = replayableApp(logging(["log.write"]));
    const { report, events } = replayRecorded(app, recorded, mocks);
    expect(replayedLabels(events)).toEqual([["reducer showQuote"], ["reducer wasLogged"]]);
    expect(app.live).toMatchObject({ quote: "v:a#1", seen: "logged;" });
    expect(report.panics).toEqual([]);
    expect(report.unhandledErrors).toEqual([]);
  });

  it("is left to it where the effect is the app's own", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const recorded = await recordHydrated(logging(["log.write"], "note"), 2);
    expect(recordedLabels(recorded)).toEqual([
      ["effect-start quote", "effect-end quote", "reducer showQuote"],
      ["reducer wasLogged"],
    ]);

    const app = replayableApp(logging(["log.write"], "note"));
    const { report, events } = replayRecorded(app, recorded, { note: { policy: "from-log" } });

    expect(replayedLabels(events)).toEqual([["reducer showQuote"], ["reducer wasLogged"]]);
    expect(app.live).toMatchObject({ quote: "v:a#1", seen: "logged;" });
    expect(report.unhandledErrors).toEqual([]);
  });

  it("is left to it with a cancel of it, and a cancel of what the server ran is not", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const stop: EffectSpec = {
      name: "stop",
      cap: "http.cancel",
      invoke: async () => ({ kind: "ok", value: null }),
    };
    const base = logging(["log.write"], "note");
    const quoted = onOk("showQuote", "quote", "quote", ($1) => $1, [
      { effect: "note", args: [entry], id: "note#1" },
      { effect: "stop", args: ["note#1"] },
      { effect: "stop", args: ["quote#1"] },
    ]);
    const app = { ...base, effects: { ...base.effects, stop }, reducers: [quoted] };
    const recorded = await recordHydrated(app, 1);
    expect(recorded[0]?.deferred).toEqual([
      { effect: "note", args: [entry], id: "note#1" },
      { effect: "stop", args: ["note#1"] },
    ]);

    const { report, events } = replayRecorded(replayableApp(app), recorded, {
      note: { policy: "from-log" },
      stop: { policy: "from-log" },
    });

    expect(events.filter((e) => e.kind === "effect-start")).toMatchObject([
      { name: "stop", args: ["quote#1"] },
    ]);
    expect(report.unhandledErrors).toEqual([]);
  });

  it("is told from one of the same effect that the server answered, by what it was given", async () => {
    const app = (): AppShape =>
      replayableApp({
        ...initApp(
          [{ effect: "quote", args: ["a"] }],
          [
            onOk("showQuote", "quote", "quote", ($1) => $1, [
              { effect: "user", args: ["private"] },
              { effect: "user", args: ["open"] },
            ]),
            onOk("showUser", "user", "user"),
          ],
        ),
        http: { renewal: httpRenewal({ 401: "renew" }) },
      });
    const { recorded, rendered } = await recordedRender(app(), {
      providers: {
        "http.get": async (input) =>
          input === "private"
            ? { kind: "err", value: httpError(401) }
            : { kind: "ok", value: `v:${input}` },
      },
    });
    expect(recorded.deferred).toEqual([{ effect: "user", args: ["private"] }]);
    expect(rendered.snapshot.slots.user).toBe("v:open");

    const replayed = replayableApp(app());
    replayRecorded(replayed, [recorded], { user: { policy: "from-log" } });
    expect(replayed.live.user).toBe("v:open");
  });

  it("is not refused inside the bootstrap when `app.caps` lacks its capability", async () => {
    const errors = captureConsole();
    const recorded = await recordHydrated(logging([]), 1);
    expect(errors).toEqual([expect.stringContaining('capability "log.write" is not declared')]);
    expect(recordedLabels(recorded)).toEqual([
      ["effect-start quote", "effect-end quote", "reducer showQuote"],
    ]);
    const { report, events } = replayRecorded(replayableApp(logging([])), recorded);
    expect(replayedLabels(events)).toEqual([["reducer showQuote"]]);
    expect(report.panics).toEqual([]);
  });
});

/** `showQuote`, emitting `user("me")` as well. */
const asksForUser = onOk("showQuote", "quote", "quote", ($1) => $1, [
  { effect: "user", args: ["me"] },
]);
const userFromLog: Record<string, EpisodeMockPolicy> = { user: { policy: "from-log" } };

type Step = EpisodeLogEntry["steps"][number];
const start = (name: string, args: unknown): Step => ({ kind: "effect-start", name, args });
const end = (name: string, value: unknown): Step => ({
  kind: "effect-end",
  name,
  result: "ok",
  value,
});
const fail = (name: string, value: unknown): Step => ({
  kind: "effect-end",
  name,
  result: "err",
  value,
});
const red = (name: string): Step => ({ kind: "reducer", name, "slot-diffs": [], emits: [] });

/** Replays a bootstrap that recorded `steps` over an app declaring `reducers`, under `mocks`. */
function replayBootstrap(
  steps: Step[],
  reducers: ReducerSpec[],
  mocks: Record<string, EpisodeMockPolicy> = {},
) {
  const bootstrap: EpisodeLogEntry = {
    id: "ep_boot",
    trigger: { kind: "ssr.hydrate", target: "/" },
    steps,
    status: "completed",
  };
  const events: ReplayEvent[] = [];
  const observe = (ev: ReplayEvent) => {
    events.push(ev);
    return "continue" as const;
  };
  const report = replayInto(replayableApp(initApp([], reducers)), [bootstrap], observe, mocks);
  return { report, events };
}

/**
 * A bootstrap log that does not show the entry reducer's result among its `app.init` results, and
 * what replaying it from that reducer alone makes: the beats, the slots, and the results reported
 * as not replayed.
 */
type FallbackRow = {
  given: string;
  steps: Step[];
  reducers: ReducerSpec[];
  mocks?: Record<string, EpisodeMockPolicy>;
  replayed: string[];
  slots: Record<string, unknown>;
  notReplayed: string[];
};

/** Replays `row`'s bootstrap, checking what every such replay makes. */
function replayFallback(row: FallbackRow) {
  const replay = replayBootstrap(row.steps, row.reducers, row.mocks);
  const { report, events } = replay;
  expect(replayedLabels(events)).toEqual([row.replayed]);
  expect(report.finalSlots).toMatchObject(row.slots);
  expect(report.fromLogResultsMissing).toEqual([]);
  expect(report.initResultsNotReplayed).toEqual(
    row.notReplayed.map((result) => ({ episodeId: "ep_boot", result })),
  );
  expect(events.at(-1)).toEqual({
    kind: "episode-end",
    episodeId: "ep_boot",
    ...(row.notReplayed.length > 0 ? { initResultsNotReplayed: row.notReplayed } : {}),
  });
  return replay;
}
