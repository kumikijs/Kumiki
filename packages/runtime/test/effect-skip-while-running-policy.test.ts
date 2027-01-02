import type { EffectSpec } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountAnswered, ok } from "./helpers/answered-app.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const policy: EffectSpec["policy"] = { kind: "skip-while-running" };

describe("policy=skip-while-running", () => {
  it("sends nothing for an emit made while a request runs, whatever its input", async () => {
    const { work, requests, results, pass } = mountAnswered("http.post", { policy });
    work("a");
    work("a");
    work("b");
    await pass(0);
    expect(requests.map(({ input }) => input)).toEqual(["a"]);
    requests[0]?.answer(ok("saved"));
    await pass(0);
    expect(results).toEqual(["a ok saved"]);
  });

  it.each([
    ["an ok", ok("saved")],
    ["an err", { kind: "err", value: "refused" } as const],
  ])("sends the next one once the request has %s", async (_what, answer) => {
    const { work, requests, pass } = mountAnswered("http.post", { policy });
    work("a");
    requests[0]?.answer(answer);
    await pass(0);
    work("b");
    expect(requests.map(({ input }) => input)).toEqual(["a", "b"]);
  });

  it("counts the wait before another attempt as running", async () => {
    const retry = { kind: "linear", n: 2, ms: 1000 } as const;
    const { work, requests, pass } = mountAnswered("http.post", { policy, retry });
    work("a");
    requests[0]?.answer({ kind: "err", value: "busy" });
    await pass(500);
    work("b");
    await pass(500);
    expect(requests.map(({ input }) => input)).toEqual(["a", "a"]);
  });
});
