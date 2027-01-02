import { readFileSync } from "node:fs";
import { regression } from "@kumikijs/examples";
import { createEpisodeLogger, type Episode, runScenario, type Scenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { withRoot } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = regression("run-reports-dispose-throw");
const SCENARIO = EXAMPLE.replace(/\.kumiki$/, ".scenario.json");

const REFUSED = "log refused the cancelled save";

const cancelled = (ep: Episode): boolean => ep.steps.some((s) => s.kind === "effect-cancel");

describe("a scenario run whose disposing throws", () => {
  it("passes the scenario's steps as before and ends with a failed dispose step holding the throw", async () => {
    const handed: Episode[] = [];
    const logger = createEpisodeLogger({
      onEpisode: (ep) => {
        handed.push(ep);
        if (cancelled(ep)) throw new Error(REFUSED);
      },
    });
    const shape = await loadApp(EXAMPLE);
    const scenario = JSON.parse(readFileSync(SCENARIO, "utf8")) as Scenario;

    const report = await withRoot((root) =>
      runScenario(shape, root, scenario, { episodeLogger: logger }),
    );

    expect(report.steps.map((s) => [s.label ?? s.action, s.ok])).toEqual([
      ...scenario.steps.map((s) => [s.label, true]),
      ["dispose", false],
    ]);
    expect(report.steps.at(-1)?.errors).toEqual([`dispose threw: ${REFUSED}`]);
    expect(report.ok).toBe(false);
    expect(handed.filter(cancelled).map((ep) => ep.trigger)).toMatchObject([
      { kind: "ui.click", target: "SaveBtn" },
    ]);
  });
});
