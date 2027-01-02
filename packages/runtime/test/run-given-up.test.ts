import type { AppShape } from "@kumikijs/runtime";
import { runScenario, smoke } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

const SETTLE = 20;
const MINUTE = 60_000;

let root: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  root = freshRoot();
});
afterEach(() => {
  vi.useRealTimers();
  root.remove();
});

type Run = (app: AppShape, signal: AbortSignal) => Promise<unknown>;

const scenario: Run = (app, signal) =>
  runScenario(app, root, { steps: [{ do: { wait: MINUTE } }] }, { settleMs: SETTLE, signal });
const smoked: Run = (app, signal) => smoke(app, root, { settleMs: SETTLE, signal });

/** Milliseconds into each run at which it is waiting where the name says. */
const WAITS: Array<[string, Run, number]> = [
  ["a scenario, as the mount settles", scenario, 0],
  ["a scenario, in a `wait` step", scenario, SETTLE + MINUTE / 2],
  ["a smoke, as the mount settles", smoked, 0],
  ["a smoke, as a click settles", smoked, SETTLE],
];

describe("a run whose signal is aborted", () => {
  it.each(WAITS)("ends at once and disposes the app: %s", async (_, run, elapsed) => {
    const shown = vi.fn(() => ({ slots: {}, emits: [] }));
    const app = bareApp({
      reducers: [lifecycleReducer("app.visible", shown)],
      root: () => ({ kind: "button", text: "go", props: {} }),
    });
    const consoleError = console.error;
    const abort = new AbortController();
    const reason = new Error("given up");

    const outcome = expect(run(app, abort.signal)).rejects.toBe(reason);
    await vi.advanceTimersByTimeAsync(elapsed);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(shown).toHaveBeenCalledTimes(1);
    // What waits for the turn to end is done, and the wait of the run is left.
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    abort.abort(reason);
    await outcome;

    expect(vi.getTimerCount()).toBe(0);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(shown).toHaveBeenCalledTimes(1);
    expect(console.error).toBe(consoleError);
  });

  it.each([
    ["scenario", scenario],
    ["smoke", smoked],
  ])("ends without waiting when it was aborted before the run: %s", async (_, run) => {
    const reason = new Error("given up");
    await expect(run(bareApp(), AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(vi.getTimerCount()).toBe(0);
  });
});
