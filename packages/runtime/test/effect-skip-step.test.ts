import type { EffectSpec } from "@kumikijs/runtime";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mountAnswered, ok } from "./helpers/answered-app.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

type Policy = NonNullable<EffectSpec["policy"]>;

const share = (freshMs: number): Policy => ({
  kind: "share",
  keyOf: (input) => String(input),
  freshMs,
});

it.each<[string, Policy, "answered" | "running", string]>([
  ["a request of its key is running", share(0), "running", "running"],
  ["an ok of its key is fresh", share(1000), "answered", "fresh"],
  ["a request is running", { kind: "skip-while-running" }, "running", "running"],
  ["its input was emitted before", { kind: "once" }, "answered", "once"],
  ["the window is open", { kind: "throttle", ms: 1000 }, "answered", "throttle"],
])("records why an emit sends nothing: %s", async (_when, policy, first, reason) => {
  const { work, requests, logger, pass } = mountAnswered("http.get", { policy });
  work("a");
  if (first === "answered") requests[0]?.answer(ok("there"));
  await pass(0);
  work("a");
  expect(requests).toHaveLength(1);
  const last = logger.list().at(-1);
  expect(last?.steps).toEqual([
    expect.objectContaining({ kind: "reducer", name: "go", emits: ["work"] }),
    { kind: "effect-skip", name: "work", args: "a", reason, ts: expect.any(Number) },
  ]);
  expect(last?.status).toBe("completed");
});
