import type { EffectSpec } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Answered, mountAnswered, ok, told } from "./helpers/answered-app.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const replaces: [what: string, policy: NonNullable<EffectSpec["policy"]>][] = [
  ["latest", { kind: "latest" }],
  ["latest-per-key", { kind: "latest-per-key", keyOf: () => "one" }],
];

/** An app with a request for "a" that runs, and then one for "b" under `policy`. */
async function replaced(cap: string, policy: EffectSpec["policy"]): Promise<Answered> {
  const mounted = mountAnswered(cap, policy ? { policy } : {});
  mounted.work("a");
  await mounted.pass(10);
  mounted.work("b");
  await mounted.pass(10);
  return mounted;
}

describe.each(replaces)("a request that %s replaces", (_what, policy) => {
  it.each([
    "http.get",
    "http.post",
    "app.search",
  ])("reaches no reducer, whatever a provider of %s goes on to answer", async (cap) => {
    const { requests, results, pass } = await replaced(cap, policy);
    expect(requests.map(({ signal }) => signal.aborted)).toEqual([true, false]);
    requests[1]?.answer(ok("new"));
    await pass(0);
    requests[0]?.answer(ok("old"));
    await pass(0);
    expect(results).toEqual(["b ok new"]);
  });

  it("is over in the log of its own trigger, and raises no error that nothing handles", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { requests, logger, pass } = await replaced("http.get", policy);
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
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("a request the program cancels", () => {
  const cancelled = async (): Promise<Answered> => {
    const mounted = mountAnswered("http.get");
    mounted.work("a");
    await mounted.pass(10);
    mounted.cancel("a");
    await mounted.pass(0);
    return mounted;
  };

  it("has its .err at once, with a provider that answers nothing", async () => {
    expect((await cancelled()).results).toEqual(["a err aborted"]);
  });

  it.each([
    ["an ok", ok("late")],
    ["an err of its own", { kind: "err", value: "gone" } as const],
  ])("has that one result alone where the provider answers %s later", async (_what, answer) => {
    const { requests, results, logger, pass } = await cancelled();
    requests[0]?.answer(answer);
    await pass(10);
    expect(results).toEqual(["a err aborted"]);
    expect(told(logger, "a")).toEqual({
      steps: ["effect-start", "effect-end"],
      status: "completed",
    });
  });

  it("does not run .ok where the answer came just before the cancel", async () => {
    const mounted = mountAnswered("http.get");
    mounted.work("a");
    await mounted.pass(10);
    mounted.requests[0]?.answer(ok("in time"));
    mounted.cancel("a");
    await mounted.pass(0);
    expect(mounted.results).toEqual(["a err aborted"]);
  });
});
