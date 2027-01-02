import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { beforeEach, describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { recordScenario, withFixture } from "./helpers/episodes.ts";

const EXAMPLE = regression("replay-runs-app-error");

// The scenario navigates, and the page's location outlives a run: a run that mounted where the
// last one left off would enter the panicking route before its first step.
beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("a panic the program's app.error reducer kept in a slot, replayed", () => {
  it("is logged with the app.error reducer's step after the panic", async () => {
    const log = await recordScenario(EXAMPLE);
    const steps = log.flatMap((ep) =>
      ep.steps.flatMap((s) => (s.kind === "panic" || s.kind === "reducer" ? [s.name] : [])),
    );
    expect(steps).toEqual(["write-past-the-end", "note-failure"]);
  });

  it.each([
    [
      "the log the scenario records",
      async () => withFixture(EXAMPLE, await recordScenario(EXAMPLE)),
    ],
    ["the example's committed fixture", async () => EXAMPLE],
  ])("passes `replay-catches` over %s", async (_, source) => {
    const path = await source();
    const { ms: _ms, ...result } = defined(
      (await testFile(path)).find((r) => r.name === "replay-catches"),
      `replay-catches's result for ${path}`,
    );
    expect(result).toEqual({ name: "replay-catches", pass: true });
  });
});
