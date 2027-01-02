import type { EffectSpec, EpisodeLogger } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Answered, mountAnswered, ok, type Request, told } from "./helpers/answered-app.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episode-apps.ts";

const WAIT = 100;

/** An app whose `work`, of `cap`, is debounced. */
const mountDebounced = (
  cap: string,
  effect: Partial<EffectSpec> = {},
  logger?: EpisodeLogger,
): Answered => mountAnswered(cap, { policy: { kind: "debounce", ms: WAIT }, ...effect }, logger);

/** The app with a request for "a" that runs, and "b" launched after it. */
async function overtaken(...args: Parameters<typeof mountDebounced>): Promise<Answered> {
  const mounted = mountDebounced(...args);
  mounted.work("a");
  await mounted.pass(WAIT);
  mounted.work("b");
  await mounted.pass(WAIT);
  return mounted;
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
  "storage.watch",
  "socket.connect",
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
    async function cancelledThenOvertaken(): Promise<Answered> {
      const mounted = mountDebounced("geo.read");
      mounted.work("a");
      await mounted.pass(WAIT);
      mounted.cancel("a");
      mounted.work("b");
      await mounted.pass(WAIT);
      return mounted;
    }

    it("has told its .err reducer so, and nothing it answers later", async () => {
      const { requests, results, logger, pass } = await cancelledThenOvertaken();
      requests[1]?.answer(ok("new"));
      await pass(0);
      requests[0]?.answer(ok("old"));
      await pass(0);
      expect(results).toEqual(["a err aborted", "b ok new"]);
      expect(told(logger, "a")).toEqual({
        steps: ["effect-start", "effect-end"],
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
