import type {
  AppShape,
  CapabilityProvider,
  Episode,
  EpisodeLogEntry,
  EpisodeMockPolicy,
  ReducerSpec,
} from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { describe, expect, it, vi } from "vitest";
import { bootstrapOf, httpEffect, httpError } from "./helpers/bootstrap.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
  recordedLabels,
  replayableApp,
  replayedLabels,
  replayInto,
  replayRecorded,
} from "./helpers/episode-apps.ts";

type HttpField = "on401" | "on403" | "on5xx";

/** An `http.get` provider that hands out `answers` in order, one per request. */
function answering(...answers: { kind: "ok" | "err"; value: unknown }[]): CapabilityProvider {
  let at = 0;
  return async () => {
    const answer = answers[at++];
    if (!answer) throw new Error(`request ${at} has no answer`);
    return answer;
  };
}

/**
 * `signedOut`, which `app.http` names for a status, declared on `on`. It writes the status of
 * the `$1` it is handed, so a run that hands it none panics; it emits `fetchMe` again while
 * `tries` is below `retries`.
 */
function signedOut(on: ReducerSpec["event"], retries = 0): ReducerSpec {
  return {
    name: "signedOut",
    event: on,
    apply: (live, p) => {
      const tries = live.tries as number;
      return {
        slots: { session: `out ${(p.$1 as { status: number }).status}`, tries: tries + 1 },
        emits: tries < retries ? [{ effect: "fetchMe", args: [] }] : [],
      };
    },
  };
}

/** `me`, `fetchMe`'s `.ok` reducer, emitting `then` after it writes the name. */
function me(then: string[] = []): ReducerSpec {
  return {
    name: "me",
    event: { kind: "effect", effect: "fetchMe", outcome: "ok" },
    apply: (_live, p) => ({
      slots: { session: (p.$1 as { name: string }).name },
      emits: then.map((effect) => ({ effect, args: [] })),
    }),
  };
}

/** An app that asks for `fetchMe` at init, with `reducers` and `app.http` set to `http`. */
function sessionApp(reducers: ReducerSpec[], http?: AppShape["http"]): Partial<AppShape> {
  return {
    slots: { session: { value: "guest" }, tries: { value: 0 } },
    caps: ["http.get"],
    effects: { fetchMe: httpEffect("fetchMe"), refresh: httpEffect("refresh") },
    init: [{ effect: "fetchMe", args: [] }],
    reducers,
    ...(http ? { http } : {}),
  };
}

/** `refresh`'s `.err` reducer, which marks the session the failure left. */
const refreshFailed: ReducerSpec = {
  name: "refreshFailed",
  event: { kind: "effect", effect: "refresh", outcome: "err" },
  apply: (live) => ({ slots: { session: `${live.session} (refresh failed)` }, emits: [] }),
};

/**
 * Waits until a live mount of `build()`, with `provider` answering its requests, holds `settled`
 * in its slots, as the SSR pass left them. The mount adds `route` beside them.
 */
async function mountSettles(
  build: () => Partial<AppShape>,
  provider: CapabilityProvider,
  settled: Record<string, unknown>,
): Promise<void> {
  const app = replayableApp(build());
  const handle = mount(app, freshRoot(), { providers: { "http.get": provider } });
  try {
    await vi.waitFor(() => expect(app.live).toMatchObject(settled));
  } finally {
    handle.dispose();
  }
}

/**
 * What replay should make of `episode`, a bootstrap of {@link sessionApp}'s one `app.init` emit:
 * its recorded beats from the entry reducer on. Replay runs no `app.init` emit, and with only the
 * one, all of that emit's steps come ahead of the reducer its result reached.
 */
function fromEntry(episode: Episode): string[][] {
  return recordedLabels([episode]).map((labels) =>
    labels.slice(labels.findIndex((label) => label.startsWith("reducer "))),
  );
}

const STATUSES: [number, HttpField][] = [
  [401, "on401"],
  [403, "on403"],
  [503, "on5xx"],
];

const DECLARED: [string, (status: number) => ReducerSpec["event"]][] = [
  [
    "the failing effect's own `.err`",
    () => ({ kind: "effect", effect: "fetchMe", outcome: "err" }),
  ],
  ["another effect's `.err`", () => ({ kind: "effect", effect: "refresh", outcome: "err" })],
  ["another effect's `.ok`", () => ({ kind: "effect", effect: "refresh", outcome: "ok" })],
  [
    "its `app.http-` event",
    (status) => ({ kind: "lifecycle", name: `app.http-${status >= 500 ? "5xx" : status}` }),
  ],
];

describe("a reducer `app.http` names for a status, entering an `ssr.hydrate` bootstrap", () => {
  it.each(
    STATUSES.flatMap(([status, field]) =>
      DECLARED.map(([declared, on]) => ({ status, field, declared, on })),
    ),
  )("replays a $status it took once, declared on $declared, as recorded", async ({
    status,
    field,
    on,
  }) => {
    const build = () => sessionApp([me(), signedOut(on(status))], { [field]: "signedOut" });
    const answers = () => answering({ kind: "err", value: httpError(status) });
    const { episode, slots } = await bootstrapOf(build, answers());
    expect(slots).toEqual({ session: `out ${status}`, tries: 1 });
    await mountSettles(build, answers(), slots);

    const { report, events } = replayRecorded(replayableApp(build()), [episode]);
    expect(report.entryResultsMissing).toEqual([]);
    expect(report.panics).toEqual([]);
    expect(report.unhandledErrors).toEqual([]);
    expect(replayedLabels(events)).toEqual(fromEntry(episode));
    expect(report.finalSlots).toEqual(slots);
  });

  it("runs once on a bootstrap that ran no reducer when the program now declares it on the failing effect's own `.err`", async () => {
    const answers = () => answering({ kind: "err", value: httpError(401) });
    const { episode } = await bootstrapOf(() => sessionApp([me()]), answers());
    expect(recordedLabels([episode])).toEqual([["effect-start fetchMe", "effect-end fetchMe"]]);
    const build = () =>
      sessionApp([me(), signedOut({ kind: "effect", effect: "fetchMe", outcome: "err" })], {
        on401: "signedOut",
      });

    const { report, events } = replayRecorded(replayableApp(build()), [episode]);
    expect(report.unhandledErrors).toEqual([]);
    expect(replayedLabels(events)).toEqual([["reducer signedOut"]]);
    expect(report.finalSlots).toEqual({ session: "out 401", tries: 1 });
  });

  it("consumes the result it took, so a `from-log` re-emit of that effect gets the next one", async () => {
    const build = () =>
      sessionApp([me(), signedOut({ kind: "effect", effect: "refresh", outcome: "err" }, 1)], {
        on401: "signedOut",
      });
    const { episode, slots } = await bootstrapOf(
      build,
      answering({ kind: "err", value: httpError(401) }, { kind: "ok", value: { name: "Yui" } }),
    );
    expect(recordedLabels([episode])).toEqual([
      [
        "effect-start fetchMe",
        "effect-end fetchMe",
        "reducer signedOut",
        "effect-start fetchMe",
        "effect-end fetchMe",
        "reducer me",
      ],
    ]);

    const { report, events } = replayRecorded(replayableApp(build()), [episode], {
      fetchMe: { policy: "from-log" },
    });
    expect(report.panics).toEqual([]);
    expect(replayedLabels(events)).toEqual(fromEntry(episode));
    expect(report.finalSlots).toEqual(slots);
    expect(slots).toEqual({ session: "Yui", tries: 1 });
  });
});

describe("an entry reducer whose recorded result `app.http` does not route to it", () => {
  type Step = EpisodeLogEntry["steps"][number];
  const bootstrap = (end: Step): EpisodeLogEntry => ({
    id: "ep_boot",
    trigger: { kind: "ssr.hydrate", target: "/" },
    steps: [
      { kind: "effect-start", name: "fetchMe" },
      end,
      { kind: "reducer", name: "signedOut", "slot-diffs": [], emits: [] },
    ],
    status: "completed",
  });
  const failed = (status: number): Step => ({
    kind: "effect-end",
    name: "fetchMe",
    result: "err",
    value: httpError(status),
  });

  it.each<{ why: string; end: Step; http?: AppShape["http"]; on?: ReducerSpec["event"] }>([
    { why: "no `app.http`", end: failed(401) },
    {
      why: "`app.http` naming it for another status",
      end: failed(401),
      http: { on403: "signedOut" },
    },
    { why: "`app.http` naming another reducer", end: failed(401), http: { on401: "me" } },
    { why: "a status `app.http` has no field for", end: failed(404), http: { on401: "signedOut" } },
    {
      why: "an `ok` result carrying a status",
      end: { kind: "effect-end", name: "fetchMe", result: "ok", value: httpError(401) },
      http: { on401: "signedOut" },
    },
    {
      why: "a declaration on its `app.http-` event",
      end: failed(404),
      http: { on401: "signedOut" },
      on: { kind: "lifecycle", name: "app.http-401" },
    },
  ])("still reports it missing under $why", ({ end, http, on }) => {
    const app = replayableApp(
      sessionApp(
        [me(), signedOut(on ?? { kind: "effect", effect: "refresh", outcome: "err" })],
        http,
      ),
    );
    const report = replayInto(app, [bootstrap(end)]);
    expect(report.entryResultsMissing).toEqual([{ episodeId: "ep_boot", reducer: "signedOut" }]);
  });
});

describe("an emit replay makes whose `err` carries a status `app.http` names", () => {
  it.each<{ declared: string; on: ReducerSpec["event"]; mock: EpisodeMockPolicy }>([
    {
      declared: "its `app.http-` event",
      on: { kind: "lifecycle", name: "app.http-401" },
      mock: { policy: "from-log" },
    },
    {
      declared: "another effect's `.err`",
      on: { kind: "effect", effect: "fetchMe", outcome: "err" },
      mock: { policy: "from-log" },
    },
    {
      declared: "its `app.http-` event",
      on: { kind: "lifecycle", name: "app.http-401" },
      mock: { policy: "fixed", outcome: "err", value: httpError(401) },
    },
  ])("runs the reducer, declared on $declared, under a $mock.policy mock", async ({ on, mock }) => {
    const build = () => sessionApp([me(["refresh"]), signedOut(on)], { on401: "signedOut" });
    const { episode, slots } = await bootstrapOf(
      build,
      answering({ kind: "ok", value: { name: "Yui" } }, { kind: "err", value: httpError(401) }),
    );
    expect(slots.session).toBe("out 401");

    const { report, events } = replayRecorded(replayableApp(build()), [episode], {
      refresh: mock,
    });
    expect(report.unhandledErrors).toEqual([]);
    expect(report.panics).toEqual([]);
    expect(replayedLabels(events)).toEqual(fromEntry(episode));
    expect(report.finalSlots).toEqual(slots);
  });

  it("runs the reducer after the effect's own `.err` reducers, as the run did", async () => {
    const build = () =>
      sessionApp(
        [me(["refresh"]), refreshFailed, signedOut({ kind: "lifecycle", name: "app.http-401" })],
        {
          on401: "signedOut",
        },
      );
    const { episode, slots } = await bootstrapOf(
      build,
      answering({ kind: "ok", value: { name: "Yui" } }, { kind: "err", value: httpError(401) }),
    );
    expect(fromEntry(episode)[0]?.slice(-2)).toEqual([
      "reducer refreshFailed",
      "reducer signedOut",
    ]);

    const { report, events } = replayRecorded(replayableApp(build()), [episode], {
      refresh: { policy: "from-log" },
    });
    expect(replayedLabels(events)).toEqual(fromEntry(episode));
    expect(report.finalSlots).toEqual(slots);
  });
});

describe("a reducer `app.http` names, handed a failed result replay makes", () => {
  it("takes the effect's name as `$2`, as the run handed it", async () => {
    const holding: ReducerSpec = {
      name: "me",
      event: { kind: "effect", effect: "fetchMe", outcome: "ok" },
      apply: () => ({ slots: {}, emits: [{ effect: "refresh", args: ["token-1"] }] }),
    };
    const outWith: ReducerSpec = {
      name: "signedOut",
      event: { kind: "lifecycle", name: "app.http-401" },
      apply: (_live, p) => ({ slots: { session: `out with ${String(p.$2)}` }, emits: [] }),
    };
    const build = () => sessionApp([holding, outWith], { on401: "signedOut" });
    const { episode, slots } = await bootstrapOf(
      build,
      answering({ kind: "ok", value: { name: "Yui" } }, { kind: "err", value: httpError(401) }),
    );
    expect(slots.session).toBe("out with refresh");

    const { report } = replayRecorded(replayableApp(build()), [episode], {
      refresh: { policy: "from-log" },
    });
    expect(report.finalSlots).toEqual(slots);
  });

  it("runs once when it is also the failing effect's own `.err` reducer, live, on the server and in replay alike", async () => {
    const build = () =>
      sessionApp(
        [me(["refresh"]), signedOut({ kind: "effect", effect: "refresh", outcome: "err" })],
        { on401: "signedOut" },
      );
    const answers = () =>
      answering({ kind: "ok", value: { name: "Yui" } }, { kind: "err", value: httpError(401) });
    const { episode, slots } = await bootstrapOf(build, answers());
    expect(fromEntry(episode)[0]?.slice(-2)).toEqual(["effect-end refresh", "reducer signedOut"]);
    expect(slots).toEqual({ session: "out 401", tries: 1 });
    await mountSettles(build, answers(), slots);

    const { report, events } = replayRecorded(replayableApp(build()), [episode], {
      refresh: { policy: "from-log" },
    });
    expect(replayedLabels(events)).toEqual(fromEntry(episode));
    expect(report.finalSlots).toEqual(slots);
  });
});

describe("the statuses `on-5xx` takes", () => {
  it.each<[number, boolean]>([
    [404, false],
    [499, false],
    [0, false],
    [500, true],
  ])("for a %i, routed: %s, live, on the server and in replay alike", async (status, routed) => {
    const build = () =>
      sessionApp(
        [me(["refresh"]), refreshFailed, signedOut({ kind: "lifecycle", name: "app.http-5xx" })],
        { on5xx: "signedOut" },
      );
    const answers = () =>
      answering({ kind: "ok", value: { name: "Yui" } }, { kind: "err", value: httpError(status) });
    const { episode, slots } = await bootstrapOf(build, answers());
    expect(slots).toEqual(
      routed
        ? { session: `out ${status}`, tries: 1 }
        : { session: "Yui (refresh failed)", tries: 0 },
    );
    await mountSettles(build, answers(), slots);

    const { report, events } = replayRecorded(replayableApp(build()), [episode], {
      refresh: { policy: "from-log" },
    });
    expect(replayedLabels(events)).toEqual(fromEntry(episode));
    expect(report.finalSlots).toEqual(slots);
  });
});

describe("a `from-log` effect whose name an object inherits", () => {
  it.each([
    "constructor",
    "toString",
  ])("answers `%s`'s re-emit after the result the entry reducer took", async (effect) => {
    const build = (): Partial<AppShape> => ({
      slots: { session: { value: "guest" }, tries: { value: 0 } },
      caps: ["http.get"],
      effects: { [effect]: httpEffect(effect) },
      init: [{ effect, args: [] }],
      reducers: [
        {
          name: "me",
          event: { kind: "effect", effect, outcome: "ok" },
          apply: (live, p) => {
            const tries = (live.tries as number) + 1;
            return {
              slots: { session: (p.$1 as { name: string }).name, tries },
              emits: tries < 2 ? [{ effect, args: [] }] : [],
            };
          },
        },
      ],
    });
    const { episode, slots } = await bootstrapOf(
      build,
      answering({ kind: "ok", value: { name: "u1" } }, { kind: "ok", value: { name: "u2" } }),
    );
    expect(slots).toEqual({ session: "u2", tries: 2 });

    const { report, events } = replayRecorded(replayableApp(build()), [episode], {
      [effect]: { policy: "from-log" },
    });
    expect(report.fromLogResultsMissing).toEqual([]);
    expect(replayedLabels(events)).toEqual(fromEntry(episode));
    expect(report.finalSlots).toEqual(slots);
  });
});
