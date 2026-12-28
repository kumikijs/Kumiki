import type { AppShape, Episode, EpisodeLogEntry, EpisodeStep } from "@kumikijs/runtime";
import { _stdlib, _stdlibTest, createEpisodeLogger, hydrate } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { recordedRender } from "./helpers/bootstrap.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { replayableApp, replayRecorded } from "./helpers/episode-apps.ts";
import { type User, userApp } from "./helpers/ssr-user-app.ts";

afterEach(() => vi.restoreAllMocks());

/** What the server's database holds of the user, of which the page shows the name. */
const ROW = { id: "u_1", name: "Yui", passwordHash: "hash-of-yui" };

const providers = { "http.get": async () => ({ kind: "ok" as const, value: ROW }) };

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
  async function hydratedLog(): Promise<EpisodeLogEntry[]> {
    const app = namedUserApp();
    const { rendered } = await recordedRender(app, { providers });
    delete app.live;
    const root = freshRoot();
    const page = hydrate(app, root, rendered, { episodeLogger: createEpisodeLogger() });
    onTestFinished(() => {
      page.dispose();
      root.remove();
    });
    root.querySelector("button")?.click();
    return JSON.parse(JSON.stringify(page.episodes())) as EpisodeLogEntry[];
  }

  it("replays on the bootstrap's writes as recorded, without running its reducers", async () => {
    const [bootstrap, click] = await hydratedLog();
    const loaded = vi.fn();
    const { report } = replayRecorded(replayableApp(namedUserApp(loaded)), [
      bootstrap as EpisodeLogEntry,
      click as EpisodeLogEntry,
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
    const { report } = replayRecorded(app, [bootstrap as EpisodeLogEntry]);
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
});
