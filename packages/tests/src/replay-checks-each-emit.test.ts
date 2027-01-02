import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { recordScenario, withFixture } from "./helpers/episodes.ts";

const EXAMPLE = regression("replay-checks-each-emit");

describe("a program's emits, each declared, replayed", () => {
  it("are logged as the run dispatched them, the standard `log` included", async () => {
    const log = await recordScenario(EXAMPLE);
    const started = log.flatMap((ep) =>
      ep.steps.flatMap((s) => (s.kind === "effect-start" ? [s.name] : [])),
    );
    expect(started).toEqual(["persist", "log"]);
  });

  it.each([
    [
      "the log the scenario records",
      async () => withFixture(EXAMPLE, await recordScenario(EXAMPLE)),
    ],
    ["the example's committed fixture", async () => EXAMPLE],
  ])("pass `replay-clean`, refused nowhere, over %s", async (_, source) => {
    const path = await source();
    const { ms: _ms, ...result } = defined(
      (await testFile(path)).find((r) => r.name === "replay-clean"),
      `replay-clean's result for ${path}`,
    );
    expect(result).toEqual({ name: "replay-clean", pass: true });
  });
});
