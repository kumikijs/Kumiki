import type { AppShape, Episode, EpisodeStep, RenderToStringOptions } from "@kumikijs/runtime";
import { _stdlib, _stdlibTest, createEpisodeLogger, hydrate } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { httpError, recordedRender } from "./helpers/bootstrap.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { memoryStorage, replayableApp, replayRecorded } from "./helpers/episode-apps.ts";
import { type User, userApp } from "./helpers/ssr-user-app.ts";

afterEach(() => vi.restoreAllMocks());

/** What the server's database holds of the user, of which the page shows the name. */
const ROW = { id: "u_1", name: "Yui", passwordHash: "hash-of-yui" };

const providers = { "http.get": async () => ({ kind: "ok" as const, value: ROW }) };

/** The answers of a server whose database is down. */
const failing = { "http.get": async () => ({ kind: "err" as const, value: httpError(500) }) };

/** `userApp` whose `userLoaded` keeps the user's id and name, and the time it did. */
function namedUserApp(onLoaded: (user: User) => void = () => {}): AppShape {
  const app = userApp();
  app.slots.loadedAt = { value: 0 };
  app.reducers = app.reducers.map((r) =>
    r.name === "userLoaded"
      ? {
          ...r,
          apply: (_live, { $1 }) => {
            const { id, name } = $1 as User;
            onLoaded({ id, name });
            return { slots: { user: { id, name }, loadedAt: _stdlib.now() }, emits: [] };
          },
        }
      : r,
  );
  return app;
}

const steps = <K extends EpisodeStep["kind"]>(ep: Episode, kind: K) =>
  ep.steps.filter((s): s is Extract<EpisodeStep, { kind: K }> => s.kind === kind);

describe("the bootstrap a page is served", () => {
  it("holds neither what an effect was given nor what it answered, which the server is handed", async () => {
    const { rendered, recorded } = await recordedRender(namedUserApp(), { providers });

    const page = JSON.stringify(rendered);
    expect(page).toContain("Yui");
    expect(page).not.toContain(ROW.passwordHash);
    expect(page).not.toContain("/api/me");

    expect(steps(recorded, "effect-start")).toMatchObject([{ args: { url: "/api/me" } }]);
    expect(steps(recorded, "effect-end")).toMatchObject([{ result: "ok", value: ROW }]);
    expect(recorded).not.toHaveProperty("withheld");
  });

  it("names each step and holds each write, as the whole episode does", async () => {
    const { rendered, recorded } = await recordedRender(namedUserApp(), { providers });
    const { bootstrap } = rendered.snapshot;
    expect(bootstrap).toBe(rendered.bootstrapEpisode);
    expect(bootstrap).toMatchObject({ id: recorded.id, trigger: recorded.trigger, withheld: true });
    expect(bootstrap.steps.map((s) => s.kind)).toEqual(recorded.steps.map((s) => s.kind));
    const [reducer] = steps(recorded, "reducer");
    expect(reducer?.["env-reads"]).toHaveLength(1);
    const { "env-reads": _reads, ...kept } = reducer ?? {};
    expect(steps(bootstrap, "reducer")).toEqual([kept]);
  });

  it("holds of each slot the last write alone, from what the first one found", async () => {
    const app = userApp();
    app.slots.raw = { value: null };
    app.reducers = app.reducers.flatMap((r) =>
      r.name === "userLoaded"
        ? [
            { ...r, name: "kept", apply: (_live, { $1 }) => ({ slots: { raw: $1 }, emits: [] }) },
            {
              ...r,
              apply: (live) => {
                const { id, name } = live.raw as User;
                return { slots: { user: { id, name }, raw: "read" }, emits: [] };
              },
            },
          ]
        : [r],
    );
    const { rendered, recorded } = await recordedRender(app, { providers });
    expect(JSON.stringify(recorded)).toContain(ROW.passwordHash);
    expect(JSON.stringify(rendered)).not.toContain(ROW.passwordHash);
    expect(
      steps(rendered.snapshot.bootstrap, "reducer").map((s) => [s.name, s["slot-diffs"]]),
    ).toEqual([
      ["kept", []],
      [
        "userLoaded",
        [
          { name: "user", before: expect.anything(), after: { id: "u_1", name: "Yui" } },
          { name: "raw", before: null, after: "read" },
        ],
      ],
    ]);
  });

  it("says that a reducer panicked, and not where in the server's code", async () => {
    captureConsole();
    const app = namedUserApp(() => {
      throw new Error("no such user", { cause: new Error("connect db.internal") });
    });
    const { rendered, recorded } = await recordedRender(app, { providers });
    const [whole] = steps(recorded, "panic");
    expect(whole?.stack).toMatch(/at .+/);
    expect(whole?.cause).toMatchObject([{ message: "connect db.internal" }]);
    expect(steps(rendered.snapshot.bootstrap, "panic")).toEqual([
      {
        kind: "panic",
        message: "no such user",
        location: 'reducer "userLoaded"',
        name: "userLoaded",
        category: "hydrate",
        ts: whole?.ts,
      },
    ]);
  });
});

describe("a log that opens on the bootstrap a page was served", () => {
  /** The episodes of a page that hydrated the server's render and was clicked once. */
  async function hydratedLog(
    app = namedUserApp(),
    answers: RenderToStringOptions["providers"] = providers,
    logger = createEpisodeLogger(),
  ): Promise<Episode[]> {
    const { rendered } = await recordedRender(app, { providers: answers });
    delete app.live;
    const root = freshRoot();
    const page = hydrate(app, root, rendered, { episodeLogger: logger });
    onTestFinished(() => {
      page.dispose();
      root.remove();
    });
    root.querySelector("button")?.click();
    return page.episodes();
  }

  it("replays on the bootstrap's writes as recorded, without running its reducers", async () => {
    const [bootstrap, click] = await hydratedLog();
    const loaded = vi.fn();
    const { report } = replayRecorded(replayableApp(namedUserApp(loaded)), [
      bootstrap as Episode,
      click as Episode,
    ]);
    expect(loaded).not.toHaveBeenCalled();
    expect(report).toMatchObject({
      finalSlots: { user: { id: "u_1", name: "Yui" }, count: 1 },
      takenAsRecorded: [bootstrap?.id],
      replayed: 1,
      panics: [],
      entryResultsMissing: [],
    });
  });

  it("passes over a write to a slot the program no longer declares", async () => {
    const [bootstrap] = await hydratedLog();
    const app = replayableApp(namedUserApp());
    delete app.slots.loadedAt;
    delete app.live.loadedAt;
    const { report } = replayRecorded(app, [bootstrap as Episode]);
    expect(report.finalSlots).toEqual({ user: { id: "u_1", name: "Yui" }, count: 0, draft: "" });
  });

  it.each([
    { given: "an episode after it", keep: 2, pass: true },
    { given: "nothing but it", keep: 1, pass: false },
  ])("in an episode-test, with $given, passes: $pass", async ({ keep, pass }) => {
    const episodes = (await hydratedLog()).slice(0, keep);
    const result = _stdlibTest.runEpisodeTest({
      name: "t",
      app: replayableApp(namedUserApp()),
      episodes,
      mocks: {},
      expect: { slotsEqual: "from-log", noPanics: true },
    });
    expect(result).toEqual(
      pass
        ? { name: "t", pass }
        : {
            name: "t",
            pass,
            expected: "at least one episode replayed",
            actual: `${episodes[0]?.id}: the copy of a bootstrap a page is served, which holds no effect's value to replay on`,
            diffAt: "episodes",
          },
    );
  });

  const boom = (): never => {
    throw new Error("no such user");
  };

  it("says of a reducer's panic on the server what the log holds of it", async () => {
    captureConsole();
    const log = await hydratedLog(namedUserApp(boom));
    const { report, events } = replayRecorded(replayableApp(namedUserApp()), log);
    const panic = {
      message: "no such user",
      location: 'reducer "userLoaded"',
      category: "hydrate",
    };
    expect(report.panics).toEqual([{ episodeId: log[0]?.id, ...panic }]);
    expect(events.filter((ev) => ev.kind === "panic")).toMatchObject([panic]);
  });

  it.each<{ why: string; change: (app: AppShape) => void; dropped: string[] }>([
    { why: "no reducer takes", change: () => {}, dropped: ["loadUser"] },
    {
      why: "a reducer of the effect takes",
      change: (app) => {
        app.reducers.push({
          name: "failed",
          event: { kind: "effect", effect: "loadUser", outcome: "err" },
          apply: () => ({ slots: { count: -1 }, emits: [] }),
        });
      },
      dropped: [],
    },
    {
      why: "the app's status handler took",
      change: (app) => {
        app.reducers.push({
          name: "down",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: { count: -1 }, emits: [] }),
        });
        app.http = { on5xx: "down" };
      },
      dropped: [],
    },
    {
      why: "the app's status handler is for another status than",
      change: (app) => {
        app.reducers.push({
          name: "signedOut",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: { count: -1 }, emits: [] }),
        });
        app.http = { on401: "signedOut" };
      },
      dropped: ["loadUser"],
    },
  ])("counts a failure on the server that $why", async ({ change, dropped }) => {
    captureConsole();
    const app = namedUserApp();
    change(app);
    const log = await hydratedLog(app, failing);
    const { report } = replayRecorded(replayableApp(app), log);
    expect(report.unhandledErrors.map((u) => u.effect)).toEqual(dropped);
  });

  it.each([
    {
      expects: { noPanics: true },
      answers: providers,
      onLoaded: boom,
      diffAt: "panics",
      actual: "no such user",
    },
    {
      expects: { noErrors: true },
      answers: failing,
      onLoaded: () => {},
      diffAt: "errors",
      actual: "loadUser",
    },
  ])("fails an episode-test that expects $expects", async ({
    expects,
    answers,
    onLoaded,
    diffAt,
    actual,
  }) => {
    captureConsole();
    const episodes = await hydratedLog(namedUserApp(onLoaded), answers);
    const result = _stdlibTest.runEpisodeTest({
      name: "t",
      app: replayableApp(namedUserApp()),
      episodes,
      mocks: {},
      expect: expects,
    });
    expect(result).toMatchObject({ pass: false, diffAt });
    expect((result as { actual: string }).actual).toContain(actual);
  });

  describe("and on an effect the server left to it", () => {
    /** `userApp` that holds the id in the volatile `draft` and logs it, which the page does. */
    function loggingApp(): AppShape {
      const app = userApp([
        {
          name: "logged",
          event: { kind: "effect", effect: "log", outcome: "ok" },
          apply: (live) => ({ slots: { count: (live.count as number) + 1 }, emits: [] }),
        },
      ]);
      app.caps.push("log.write");
      app.slots.draft = { value: ROW.id, volatile: true };
      app.reducers = app.reducers.map((r) =>
        r.name === "userLoaded"
          ? {
              ...r,
              apply: ({ draft: id }, { $1 }) => {
                const message = `${($1 as User).name} came`;
                return {
                  slots: {},
                  emits: [{ effect: "log", args: [{ level: "info", message, data: { id } }] }],
                };
              },
            }
          : r,
      );
      return app;
    }

    it("holds no text of a volatile slot, in memory or in localStorage", async () => {
      const printed = vi.spyOn(console, "log").mockImplementation(() => {});
      const { impl: localStorageImpl, backing } = memoryStorage();
      const logger = createEpisodeLogger({ localStorage: true, localStorageImpl });
      const log = await hydratedLog(loggingApp(), providers, logger);
      const emitted = { level: "info", message: "Yui came" };
      expect(printed).toHaveBeenCalledWith("[kumiki]", { ...emitted, data: { id: "u_1" } });
      await vi.waitFor(() => expect(JSON.stringify(logger.list())).toContain("logged"));

      const args = [{ ...emitted, data: { id: "[volatile]" } }];
      expect(log[0]?.deferred).toEqual([{ effect: "log", args }]);
      const kept = JSON.stringify(logger.list());
      expect(kept).toContain("Yui came");
      expect(kept).not.toContain("u_1");
      expect([...backing.values()].join()).toContain("Yui came");
      expect([...backing.values()].join()).not.toContain("u_1");
    });
  });
});
