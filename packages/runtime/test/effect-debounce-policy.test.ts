import type { AppShape, EffectResult, EffectSpec, EpisodeLogger } from "@kumikijs/runtime";
import { createEpisodeLogger } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { mountLogged, SINK_DOWN, throwingLogger } from "./helpers/episode-apps.ts";

const WAIT = 100;

type Request = { input: unknown; signal: AbortSignal; answer: (result: EffectResult) => void };

type Mounted = {
  /** Emits `work` with `input`. */
  work: (input: string) => void;
  /** Emits a cancel of the request that the emit of `input` names. */
  cancel: (input: string) => void;
  /** Lets `ms` pass. */
  pass: (ms: number) => Promise<unknown>;
  /** The requests launched, in order. */
  requests: Request[];
  /** What the result reducers of `work` were handed, in order. */
  results: string[];
  logger: EpisodeLogger;
};

/** What a test handed the reducer it dispatched. */
const inputOf = ({ $el }: Record<string, unknown>): string => ($el as { input: string }).input;

/** An app whose `work`, of `cap`, is debounced, and answers when the test says so. */
function mountDebounced(
  cap: string,
  effect: Partial<EffectSpec> = {},
  logger = createEpisodeLogger(),
): Mounted {
  const requests: Request[] = [];
  const results: string[] = [];
  const invoke: EffectSpec["invoke"] = (input, _caps, signal) =>
    new Promise((answer) => requests.push({ input, signal: signal as AbortSignal, answer }));
  const app: AppShape = bareApp({
    caps: [cap, "http.cancel"],
    effects: {
      work: { name: "work", cap, policy: { kind: "debounce", ms: WAIT }, invoke, ...effect },
      cancel: {
        name: "cancel",
        cap: "http.cancel",
        invoke: async () => ({ kind: "ok", value: null }),
      },
    },
    reducers: [
      {
        name: "go",
        event: { kind: "ui", ev: "click" },
        apply: (_live, payload) => ({
          slots: {},
          emits: [{ effect: "work", args: [inputOf(payload)], id: `work#${inputOf(payload)}` }],
        }),
      },
      {
        name: "stop",
        event: { kind: "ui", ev: "click" },
        apply: (_live, payload) => ({
          slots: {},
          emits: [{ effect: "cancel", args: [`work#${inputOf(payload)}`] }],
        }),
      },
      ...(["ok", "err"] as const).map((outcome) => ({
        name: `on-${outcome}`,
        event: { kind: "effect" as const, effect: "work", outcome },
        apply: (_live: unknown, { $1, $2 }: Record<string, unknown>) => {
          results.push(`${String($2)} ${outcome} ${String($1)}`);
          return { slots: {}, emits: [] };
        },
      })),
    ],
    root: () => ({ kind: "column", children: [] }),
  });
  const { dispatch, dispose } = mountLogged(app, logger);
  onTestFinished(dispose);
  return {
    work: (input) => dispatch("go", { input }),
    cancel: (input) => dispatch("stop", { input }),
    pass: (ms) => vi.advanceTimersByTimeAsync(ms),
    requests,
    results,
    logger,
  };
}

const ok = (value: string): EffectResult => ({ kind: "ok", value });

/** The app with a request for "a" that runs, and "b" launched after it. */
async function overtaken(...args: Parameters<typeof mountDebounced>): Promise<Mounted> {
  const mounted = mountDebounced(...args);
  mounted.work("a");
  await mounted.pass(WAIT);
  mounted.work("b");
  await mounted.pass(WAIT);
  return mounted;
}

/** The kinds of the steps the episode that emitted `input` holds past its reducer, and its status. */
function told(logger: EpisodeLogger, input: string): unknown {
  const episode = logger
    .list()
    .find((ep) => ep.steps.some((s) => s.kind === "effect-start" && s.args === input));
  const steps = episode?.steps.map((s) => s.kind).filter((kind) => kind.startsWith("effect-"));
  return { steps, status: episode?.status };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each([
  "http.get",
  "storage.read",
  "session.read",
  "indexed.read",
  "clipboard.read",
  "geo.read",
])("a debounced %s that launches while an older one runs", (cap) => {
  it("aborts the older one, whose result reaches no reducer", async () => {
    const { requests, results, pass } = await overtaken(cap);
    const [older, newer] = requests as [Request, Request];
    expect([older.signal.aborted, newer.signal.aborted]).toEqual([true, false]);
    newer.answer(ok("new"));
    await pass(0);
    older.answer(ok("old"));
    await pass(0);
    expect(results).toEqual(["b ok new"]);
  });
});

describe.each([
  "http.post",
  "http.put",
  "http.patch",
  "http.delete",
  "storage.write",
  "session.write",
  "indexed.write",
  "indexed.delete",
  "clipboard.write",
  "payments.charge",
])("a debounced %s that launches while an older one runs", (cap) => {
  it("leaves the older one to run to its end", async () => {
    const { requests, results, pass } = await overtaken(cap);
    const [older, newer] = requests as [Request, Request];
    expect([older.signal.aborted, newer.signal.aborted]).toEqual([false, false]);
    newer.answer(ok("new"));
    older.answer(ok("old"));
    await pass(0);
    expect(results.sort()).toEqual(["a ok old", "b ok new"]);
  });
});

describe("a debounced read that a newer emit overtakes", () => {
  it("still delivers a result that comes while the newer emit waits", async () => {
    const { requests, results, work, pass } = mountDebounced("http.get");
    work("a");
    await pass(WAIT);
    work("b");
    await pass(WAIT - 1);
    requests[0]?.answer(ok("old"));
    await pass(1);
    requests[1]?.answer(ok("new"));
    await pass(0);
    expect(results).toEqual(["a ok old", "b ok new"]);
  });

  it("goes on when the newer emit is cancelled before it launches", async () => {
    const { requests, results, work, cancel, pass } = mountDebounced("http.get");
    work("a");
    await pass(WAIT);
    work("b");
    cancel("b");
    await pass(WAIT);
    expect(requests).toHaveLength(1);
    requests[0]?.answer(ok("only"));
    await pass(0);
    expect(results).toEqual(["a ok only"]);
  });

  it("makes no further attempt when it was waiting to retry", async () => {
    const { requests, results, pass } = await overtaken("http.get", {
      retry: { kind: "linear", n: 2, ms: WAIT * 2 },
      invoke: async (input) =>
        input === "a" ? { kind: "err", value: { status: 503 } } : ok("new"),
    });
    await pass(WAIT * 4);
    expect(requests).toEqual([]);
    expect(results).toEqual(["b ok new"]);
  });

  it("is over in the log, as an emit replaced before it launched is", async () => {
    const { requests, logger, pass } = await overtaken("http.get");
    requests[1]?.answer(ok("new"));
    await pass(0);
    expect(told(logger, "a")).toEqual({
      steps: ["effect-start", "effect-cancel"],
      status: "completed",
    });
    expect(told(logger, "b")).toEqual({
      steps: ["effect-start", "effect-end"],
      status: "completed",
    });
  });

  it("is cancelled by its id as the newer one, which took its place", async () => {
    const { requests, cancel } = await overtaken("http.get");
    cancel("a");
    expect(requests[1]?.signal.aborted).toBe(true);
  });

  describe("after the program cancelled it, before it answered", () => {
    async function cancelledThenOvertaken(): Promise<Mounted> {
      const mounted = mountDebounced("geo.read");
      mounted.work("a");
      await mounted.pass(WAIT);
      mounted.cancel("a");
      mounted.work("b");
      await mounted.pass(WAIT);
      return mounted;
    }

    it("tells its .err reducer what it answers, as any cancelled request does", async () => {
      const { requests, results, logger, pass } = await cancelledThenOvertaken();
      requests[0]?.answer({ kind: "err", value: "aborted" });
      requests[1]?.answer(ok("new"));
      await pass(0);
      expect(results).toEqual(["a err aborted", "b ok new"]);
      expect(told(logger, "a")).toEqual({
        steps: ["effect-start", "effect-end"],
        status: "completed",
      });
    });

    it("tells no reducer an answer that is not the newer one's", async () => {
      const { requests, results, logger, pass } = await cancelledThenOvertaken();
      requests[1]?.answer(ok("new"));
      await pass(0);
      requests[0]?.answer(ok("old"));
      await pass(0);
      expect(results).toEqual(["b ok new"]);
      expect(told(logger, "a")).toEqual({
        steps: ["effect-start", "effect-cancel"],
        status: "completed",
      });
    });

    it("leaves the newer one alone when it is cancelled again", async () => {
      const { requests, cancel } = await cancelledThenOvertaken();
      cancel("a");
      expect(requests.map(({ signal }) => signal.aborted)).toEqual([true, false]);
    });
  });

  it("does not keep the newer one from launching when the log cannot take that it is over", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const logger = throwingLogger("cancelPendingEffect", () => true);
    const { requests, results, pass } = await overtaken("http.get", {}, logger);
    requests[1]?.answer(ok("new"));
    await pass(0);
    expect(results).toEqual(["b ok new"]);
    expect(vi.mocked(console.error).mock.calls.join("\n")).toContain(SINK_DOWN);
  });
});
