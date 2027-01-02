import type { AppShape, EffectResult, EffectSpec, ReducerSpec } from "@kumikijs/runtime";
import { createEpisodeLogger, httpRenewal, hydrate, renderToString } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountLogged, replayableApp, replayInto } from "./helpers/episode-apps.ts";

type Request = { name: string; token: string; answer: (result: EffectResult) => void };

const refused = (status: number): EffectResult => ({
  kind: "err",
  value: { status, message: `HTTP ${status}`, body: { _tag: "None" } },
});
const ok = (value: unknown): EffectResult => ({ kind: "ok", value });

/** A reducer that puts `name` and what it ran on into the `log` slot, and writes `slots`. */
const logging = (
  name: string,
  event: ReducerSpec["event"],
  slots: (payload: Record<string, unknown>) => Record<string, unknown> = () => ({}),
): ReducerSpec => ({
  name,
  event,
  apply: (live, payload) => {
    const { $1, $2 } = payload;
    const told = ($1 as { message?: string } | null)?.message ?? $1;
    const line = `${name}(${String(told)}, ${String($2)})`;
    return { slots: { log: [...(live.log as string[]), line], ...slots(payload) }, emits: [] };
  },
});

const emitting = (name: string, effect: string, id?: string): ReducerSpec => ({
  name,
  event: { kind: "ui", ev: "click" },
  apply: (_live, { $el }) => ({
    slots: {},
    emits: [{ effect, args: [($el as { input?: unknown }).input], ...(id ? { id } : {}) }],
  }),
});

/**
 * An app that answers a 401 to `load` with `refresh`. Each request waits for the test to answer it,
 * and carries the `token` slot as it stood when it was sent. Fake timers are needed.
 */
function shape(
  policy?: EffectSpec["policy"],
  renews: Parameters<typeof httpRenewal>[0] = { 401: "refresh" },
): { app: AppShape; requests: Request[] } {
  const requests: Request[] = [];
  const effect = (name: string): EffectSpec => ({
    name,
    cap: "http.get",
    httpError: true,
    invoke: () =>
      new Promise((answer) =>
        requests.push({ name, token: String(app.live?.token ?? "old"), answer }),
      ),
  });
  const app: AppShape = bareApp({
    slots: { log: { value: [] }, token: { value: "old" } },
    caps: ["http.get", "http.cancel"],
    http: { renewal: httpRenewal(renews) },
    effects: {
      load: { ...effect("load"), ...(policy ? { policy } : {}) },
      refresh: effect("refresh"),
      reauth: effect("reauth"),
      cancel: {
        name: "cancel",
        cap: "http.cancel",
        invoke: async () => ({ kind: "ok", value: null }),
      },
    },
    reducers: [
      emitting("go", "load"),
      emitting("goRefresh", "refresh"),
      emitting("stop", "cancel"),
      logging("loaded", { kind: "effect", effect: "load", outcome: "ok" }),
      logging("failed", { kind: "effect", effect: "load", outcome: "err" }),
      logging("renewed", { kind: "effect", effect: "refresh", outcome: "ok" }, ({ $1 }) => ({
        token: $1,
      })),
      logging("signedOut", { kind: "effect", effect: "refresh", outcome: "err" }),
      logging("lockedOut", { kind: "effect", effect: "reauth", outcome: "err" }),
    ],
    root: () => ({ kind: "column", children: [] }),
  });
  return { app, requests };
}

function mounted(...of: Parameters<typeof shape>) {
  const { app, requests } = shape(...of);
  const logger = createEpisodeLogger();
  const { dispatch, dispose } = mountLogged(app, logger);
  onTestFinished(dispose);
  const answer = async (at: number, result: EffectResult): Promise<void> => {
    requests[at]?.answer(result);
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    load: (input: string) => dispatch("go", { input }),
    refresh: () => dispatch("goRefresh", {}),
    cancel: (id: string) => dispatch("stop", { input: id }),
    answer,
    sent: () => requests.map(({ name, token }) => `${name} ${token}`),
    log: () => app.live?.log,
    logger,
    app,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("a request refused with a status that an effect renews", () => {
  it("is sent again once the effect's reducers ran, and runs no .err", async () => {
    const t = mounted();
    t.load("a");
    await t.answer(0, refused(401));
    expect(t.sent()).toEqual(["load old", "refresh old"]);
    expect(t.log()).toEqual([]);
    await t.answer(1, ok("new"));
    expect(t.sent()).toEqual(["load old", "refresh old", "load new"]);
    await t.answer(2, ok("A"));
    expect(t.log()).toEqual(["renewed(new, null)", "loaded(A, a)"]);
  });

  it("shares one run of the effect with the others that are refused", async () => {
    const t = mounted();
    for (const input of ["a", "b", "c"]) t.load(input);
    await t.answer(0, refused(401));
    await t.answer(1, refused(401));
    await t.answer(3, ok("new"));
    expect(t.sent().slice(3)).toEqual(["refresh old", "load new", "load new"]);
    // Sent with the old token and answered late: nothing has to be renewed again.
    await t.answer(2, refused(401));
    expect(t.sent().slice(6)).toEqual(["load new"]);
  });

  it("waits for a run that a reducer emitted", async () => {
    const t = mounted();
    t.load("a");
    t.refresh();
    await t.answer(0, refused(401));
    expect(t.sent()).toEqual(["load old", "refresh old"]);
    await t.answer(1, ok("new"));
    expect(t.sent().slice(2)).toEqual(["load new"]);
  });

  it("is sent again once: a second refusal is its failure", async () => {
    const t = mounted();
    t.load("a");
    await t.answer(0, refused(401));
    await t.answer(1, ok("new"));
    await t.answer(2, refused(401));
    expect(t.log()).toEqual(["renewed(new, null)", "failed(HTTP 401, a)"]);
    expect(t.sent()).toHaveLength(3);
  });

  it("fails with that status where the effect fails, and so does one refused meanwhile", async () => {
    const t = mounted();
    t.load("a");
    t.load("b");
    await t.answer(0, refused(401));
    await t.answer(2, refused(403));
    await t.answer(1, refused(401));
    expect(t.sent()).toHaveLength(3);
    expect(t.log()).toEqual([
      "signedOut(HTTP 403, null)",
      "failed(HTTP 401, a)",
      "failed(HTTP 401, b)",
    ]);
  });

  it("has the effect run again for a later refusal", async () => {
    const t = mounted();
    t.load("a");
    await t.answer(0, refused(401));
    await t.answer(1, refused(500));
    t.load("b");
    await t.answer(2, refused(401));
    expect(t.sent().slice(2)).toEqual(["load old", "refresh old"]);
  });

  it("is cancelled at once while it waits", async () => {
    const t = mounted({ kind: "latest" });
    t.load("a");
    await t.answer(0, refused(401));
    t.cancel("load:_");
    await vi.advanceTimersByTimeAsync(0);
    expect(t.log()).toEqual(["failed(aborted, a)"]);
    await t.answer(1, ok("new"));
    expect(t.sent()).toHaveLength(2);
  });

  it("gives way to a newer request while it waits", async () => {
    const t = mounted({ kind: "latest" });
    t.load("a");
    await t.answer(0, refused(401));
    t.load("b");
    await t.answer(1, ok("new"));
    await t.answer(2, ok("B"));
    expect(t.sent()).toEqual(["load old", "refresh old", "load old"]);
    expect(t.log()).toEqual(["renewed(new, null)", "loaded(B, b)"]);
  });
});

describe("a refusal that nothing renews", () => {
  it("goes to .err: another status, and one of the renewing effect itself", async () => {
    const t = mounted();
    t.load("a");
    await t.answer(0, refused(403));
    t.refresh();
    await t.answer(1, refused(401));
    expect(t.log()).toEqual(["failed(HTTP 403, a)", "signedOut(HTTP 401, null)"]);
    expect(t.sent()).toHaveLength(2);
  });
});

describe("two effects that renew", () => {
  it("do not wait for each other: the refusal of one is its failure", async () => {
    const t = mounted(undefined, { 401: "refresh", 403: "reauth" });
    t.load("a");
    await t.answer(0, refused(401));
    await t.answer(1, refused(403));
    expect(t.sent()).toEqual(["load old", "refresh old"]);
    expect(t.log()).toEqual(["signedOut(HTTP 403, null)", "failed(HTTP 401, a)"]);
  });
});

describe("the episodes of a renewal", () => {
  it("log the effect under the status that ran it, and replay to the same slots", async () => {
    const t = mounted();
    t.load("a");
    await t.answer(0, refused(401));
    await t.answer(1, ok("new"));
    await t.answer(2, ok("A"));
    const episodes = t.logger.list();
    expect(episodes.map((ep) => [ep.trigger.kind, ep.status])).toEqual([
      ["ui.click", "completed"],
      ["app.http-401", "completed"],
    ]);
    const live = { ...t.app.live };
    const replayed = replayableApp(shape().app);
    const mocks = { load: { policy: "from-log" } } as const;
    replayInto(replayed, JSON.parse(JSON.stringify(episodes)), undefined, mocks);
    expect(replayed.live.token).toBe(live.token);
    expect([...(replayed.live.log as string[])].sort()).toEqual([...(live.log as string[])].sort());
  });
});

describe("a server render", () => {
  it("leaves the refused request to the page, which renews and sends it again", async () => {
    const onServer = shape();
    onServer.app.init = [{ effect: "load", args: ["a"] }];
    const rendering = renderToString(onServer.app);
    onServer.requests[0]?.answer(refused(401));
    const rendered = await rendering;
    expect(onServer.requests).toHaveLength(1);
    expect(rendered.bootstrapEpisode.deferred).toEqual([{ effect: "load", args: ["a"] }]);
    expect(rendered.snapshot.slots.log).toEqual([]);

    const { app, requests } = shape();
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const { dispose } = hydrate(app, root, rendered);
    onTestFinished(dispose);
    for (const result of [refused(401), ok("new"), ok("A")]) {
      requests.at(-1)?.answer(result);
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(app.live?.log).toEqual(["renewed(new, null)", "loaded(A, a)"]);
  });
});
