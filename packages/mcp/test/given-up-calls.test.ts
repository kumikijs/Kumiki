import * as fs from "node:fs";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COUNTER,
  call,
  FIX_COUNTER_TESTS,
  FIX_FAILING_SINGLE,
  useWorkdir,
  withClient,
} from "./helpers/client.ts";

// A plain-object namespace, so `vi.spyOn(fs, ...)` can replace an export.
vi.mock("node:fs", async (importOriginal) => ({ ...(await importOriginal<typeof fs>()) }));

afterEach(() => {
  vi.restoreAllMocks();
});

const WAITS_A_MINUTE = { path: COUNTER, scenario: { steps: [{ do: { wait: 60_000 } }] } };

/** A call of `name`, and the way for the client to cancel it. */
function cancellable(client: Client, name: string, args: Record<string, unknown>) {
  const abort = new AbortController();
  const ended = client
    .callTool({ name, arguments: args }, undefined, { signal: abort.signal })
    .then(
      () => "answered",
      () => "cancelled",
    );
  return { ended, cancel: () => abort.abort() };
}

describe("a call the client cancels", () => {
  const workdir = useWorkdir();
  const copyOf = (from: string): string => {
    const file = join(workdir.path, "copy.kumiki");
    copyFileSync(from, file);
    return file;
  };

  it.each<[string, () => Record<string, unknown>]>([
    ["kumiki_smoke", () => ({ path: COUNTER })],
    ["kumiki_run_scenario", () => WAITS_A_MINUTE],
    ["kumiki_test", () => ({ path: FIX_COUNTER_TESTS })],
    [
      "kumiki_auto_patch",
      () => ({
        path: copyOf(FIX_FAILING_SINGLE),
        testName: "greet-should-say-planet",
        apply: true,
      }),
    ],
  ])("holds up no later call, waiting or running: %s", async (name, args) => {
    const loads = vi.spyOn(fs, "mkdtempSync");
    await withClient(async (client) => {
      const running = cancellable(client, "kumiki_run_scenario", WAITS_A_MINUTE);
      await vi.waitFor(() => expect(loads).toHaveBeenCalledTimes(1));
      const waiting = cancellable(client, name, args());
      const later = call(client, "kumiki_test", { path: FIX_COUNTER_TESTS });
      waiting.cancel();
      running.cancel();
      expect(await Promise.all([running.ended, waiting.ended])).toEqual(["cancelled", "cancelled"]);
      expect(await later).toMatchObject({ isError: false });
      expect(loads).toHaveBeenCalledTimes(2);
    });
  });

  it("writes no repair", async () => {
    const file = copyOf(FIX_FAILING_SINGLE);
    await withClient(async (client) => {
      const running = cancellable(client, "kumiki_run_scenario", WAITS_A_MINUTE);
      const waiting = cancellable(client, "kumiki_auto_patch", {
        path: file,
        testName: "greet-should-say-planet",
        apply: true,
      });
      waiting.cancel();
      running.cancel();
      await call(client, "kumiki_test", { path: FIX_COUNTER_TESTS });
    });
    expect(readFileSync(file, "utf8")).toBe(readFileSync(FIX_FAILING_SINGLE, "utf8"));
  });
});
