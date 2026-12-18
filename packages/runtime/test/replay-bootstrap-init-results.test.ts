import type {
  AppShape,
  CapabilityProvider,
  EpisodeLogEntry,
  EpisodeMockPolicy,
  ReducerSpec,
  ReplayEvent,
} from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { bootstrapOf, httpEffect, httpError } from "./helpers/bootstrap.ts";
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
  emits: { effect: string; args: unknown[] }[] = [],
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
  ])("replays every reducer each reached, given $given", async ({
    init,
    reducers,
    replayed,
    slots,
  }) => {
    const build = () => initApp(init, reducers);
    const recorded = await bootstrapOf(build, counting());
    expect(recorded.slots).toMatchObject(slots);
    expect(recordedLabels([recorded.episode])[0]?.filter((l) => l.startsWith("reducer "))).toEqual(
      replayed,
    );

    const { report, events } = replayRecorded(replayableApp(build()), [recorded.episode]);
    expect(report.entryResultsMissing).toEqual([]);
    expect(report.panics).toEqual([]);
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

  it.each<{ given: string; steps: Step[]; reducers: ReducerSpec[] }>([
    {
      given: "the log lost its result",
      steps: [start("quote", "today"), red("showQuote")],
      reducers: [showQuote],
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
    },
  ])("still runs the entry reducer alone with no `$1`, and reports it, when $given", ({
    steps,
    reducers,
  }) => {
    const { report, events } = replayBootstrap(steps, reducers);
    expect(report.entryResultsMissing).toEqual([{ episodeId: "ep_boot", reducer: "showQuote" }]);
    expect(replayedLabels(events)).toEqual([["reducer showQuote"]]);
    expect(report.finalSlots).toMatchObject({ quote: undefined });
  });

  it.each<{ given: string; steps: Step[] }>([
    {
      given: "records no `effect-start`",
      steps: [end("quote", "Stay curious"), end("user", "Yui"), red("showQuote")],
    },
    {
      given: "records no `effect-start` for the entry's result",
      steps: [
        start("user", "me"),
        end("user", "Yui"),
        end("quote", "Stay curious"),
        red("showQuote"),
      ],
    },
  ])("replays from the entry reducer alone, on its recorded result, when the log $given", ({
    steps,
  }) => {
    const { report, events } = replayBootstrap(steps, [
      showQuote,
      onOk("showUser", "user", "user"),
    ]);
    expect(report.entryResultsMissing).toEqual([]);
    expect(replayedLabels(events)).toEqual([["reducer showQuote"]]);
    expect(report.finalSlots).toMatchObject({ quote: "Stay curious", user: "-" });
  });
});

type Step = EpisodeLogEntry["steps"][number];
const start = (name: string, args: unknown): Step => ({ kind: "effect-start", name, args });
const end = (name: string, value: unknown): Step => ({
  kind: "effect-end",
  name,
  result: "ok",
  value,
});
const red = (name: string): Step => ({ kind: "reducer", name, "slot-diffs": [], emits: [] });

/** Replays a bootstrap that recorded `steps` over an app declaring `reducers`. */
function replayBootstrap(steps: Step[], reducers: ReducerSpec[]) {
  const bootstrap: EpisodeLogEntry = {
    id: "ep_boot",
    trigger: { kind: "ssr.hydrate", target: "/" },
    steps,
    status: "completed",
  };
  const events: ReplayEvent[] = [];
  const report = replayInto(replayableApp(initApp([], reducers)), [bootstrap], (ev) => {
    events.push(ev);
    return "continue";
  });
  return { report, events };
}
