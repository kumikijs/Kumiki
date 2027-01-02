import type { EffectSpec } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Answered, mountAnswered, ok } from "./helpers/answered-app.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const shared = (freshMs = 0, more: Partial<EffectSpec> = {}): Answered =>
  mountAnswered("http.get", {
    policy: { kind: "share", keyOf: (input) => String(input), freshMs },
    ...more,
  });

const inputs = ({ requests }: Answered): unknown[] => requests.map(({ input }) => input);

describe("policy=share", () => {
  it("sends one request for two emits of a key, and gives its result once", async () => {
    const app = shared();
    app.work("1");
    app.work("1");
    expect(inputs(app)).toEqual(["1"]);
    app.requests[0]?.answer(ok("Ada"));
    await app.pass(0);
    expect(app.results).toEqual(["1 ok Ada"]);
  });

  it("sends one for each key", () => {
    const app = shared();
    app.work("1");
    app.work("2");
    app.work("1");
    expect(inputs(app)).toEqual(["1", "2"]);
  });

  it("sends again after the result, with no time for it to stay fresh", async () => {
    const app = shared();
    app.work("1");
    app.requests[0]?.answer(ok("Ada"));
    await app.pass(0);
    app.work("1");
    expect(inputs(app)).toEqual(["1", "1"]);
  });

  it("sends nothing while an ok is fresh, and again once it is not", async () => {
    const app = shared(30_000);
    app.work("1");
    app.requests[0]?.answer(ok("Ada"));
    await app.pass(29_999);
    app.work("1");
    app.work("2");
    expect(inputs(app)).toEqual(["1", "2"]);
    await app.pass(1);
    app.work("1");
    expect(inputs(app)).toEqual(["1", "2", "1"]);
  });

  it("counts the time from the ok, not from the emit", async () => {
    const app = shared(1_000);
    app.work("1");
    await app.pass(5_000);
    app.requests[0]?.answer(ok("Ada"));
    await app.pass(500);
    app.work("1");
    expect(inputs(app)).toEqual(["1"]);
  });

  it("keeps nothing of a failure", async () => {
    const app = shared(30_000);
    app.work("1");
    app.requests[0]?.answer({ kind: "err", value: "down" });
    await app.pass(0);
    app.work("1");
    expect(inputs(app)).toEqual(["1", "1"]);
  });

  it("is joined through the wait before another attempt", async () => {
    const app = shared(0, { retry: { kind: "linear", n: 2, ms: 1000 } });
    app.work("1");
    app.requests[0]?.answer({ kind: "err", value: "down" });
    await app.pass(500);
    app.work("1");
    expect(inputs(app)).toEqual(["1"]);
    await app.pass(500);
    expect(inputs(app)).toEqual(["1", "1"]);
  });
});

describe("a refetch", () => {
  it("is sent while an ok is fresh, and is joined by the emits after it", async () => {
    const app = shared(30_000);
    app.work("1");
    app.requests[0]?.answer(ok("Ada"));
    await app.pass(0);
    app.refetch("1");
    app.work("1");
    expect(inputs(app)).toEqual(["1", "1"]);
    app.requests[1]?.answer(ok("Ada L."));
    await app.pass(0);
    expect(app.results).toEqual(["1 ok Ada", "1 ok Ada L."]);
  });

  it("takes the place of a request that is running, whose result no reducer gets", async () => {
    const app = shared();
    app.work("1");
    app.refetch("1");
    expect(app.requests.map(({ signal }) => signal.aborted)).toEqual([true, false]);
    app.requests[0]?.answer(ok("old"));
    app.requests[1]?.answer(ok("new"));
    await app.pass(0);
    expect(app.results).toEqual(["1 ok new"]);
  });

  it("leaves nothing fresh when it fails", async () => {
    const app = shared(30_000);
    app.work("1");
    app.requests[0]?.answer(ok("Ada"));
    await app.pass(0);
    app.refetch("1");
    app.requests[1]?.answer({ kind: "err", value: "down" });
    await app.pass(0);
    app.work("1");
    expect(inputs(app)).toEqual(["1", "1", "1"]);
  });

  it("leaves another key alone", async () => {
    const app = shared(30_000);
    app.work("1");
    app.requests[0]?.answer(ok("Ada"));
    await app.pass(0);
    app.refetch("2");
    app.work("1");
    expect(inputs(app)).toEqual(["1", "2"]);
  });
});
