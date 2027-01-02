import { readFileSync } from "node:fs";
import { atPageRoot } from "@kumikijs/cli";
import { exampleLabel, type ScenarioCase } from "@kumikijs/examples";
import { runScenario, type Scenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { withRoot } from "./dom.ts";
import { loadApp } from "./load.ts";
import { failureDetail } from "./scenario.ts";

async function expectPassesScenario(s: ScenarioCase): Promise<void> {
  atPageRoot();
  const app = await loadApp(s.kumiki, { scriptedResults: true });
  const scenario = JSON.parse(readFileSync(s.scenario, "utf8")) as Scenario;
  const report = await withRoot((root) => runScenario(app, root, scenario));
  expect(report.ok, failureDetail(report)).toBe(true);
}

/** Each of `cases`: its example passes the scenario beside it. */
export function describeScenarios(cases: readonly ScenarioCase[]): void {
  describe.each(cases.map((s) => ({ ...s, name: exampleLabel(s.scenario) })))("$name", (s) => {
    it("passes", () => expectPassesScenario(s));
  });
}
