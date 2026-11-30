import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runScenarioSource } from "@kumikijs/cli";
import type { Scenario } from "@kumikijs/runtime";
import { expect, it } from "vitest";
import { failureDetail } from "./helpers/scenario.ts";

// A learning-cost task scores what an output does against hidden acceptance scenarios, and its
// reference solution shows that every one of them can be met. A change that breaks a reference's
// criterion would score every output of that task against a criterion nothing can pass.
const learningCost = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "benchmarks",
  "learning-cost",
);

const cases = readdirSync(learningCost)
  .filter((task) => existsSync(join(learningCost, task, "reference", "app.kumiki")))
  .flatMap((task) =>
    readdirSync(join(learningCost, task, "acceptance"))
      .filter((f) => f.endsWith(".scenario.json"))
      .map((f) => ({ task, criterion: f.slice(0, -".scenario.json".length) })),
  );

// A floor at the current count: an empty it.each registers nothing and passes.
it("finds the criteria", () => {
  expect(cases.length).toBeGreaterThanOrEqual(86);
});

/** Run `criterion` of `task` on `program`, a path under the task's directory. */
async function score(task: string, criterion: string, program: string) {
  // As acceptance.mjs does: every criterion starts at `/`, whatever the last one left.
  window.history.replaceState(null, "", "/");
  const source = readFileSync(join(learningCost, task, program), "utf8");
  const scenario = JSON.parse(
    readFileSync(join(learningCost, task, "acceptance", `${criterion}.scenario.json`), "utf8"),
  ) as Scenario;
  return runScenarioSource(source, scenario);
}

it.each(cases)("$task reference meets $criterion", async ({ task, criterion }) => {
  const report = await score(task, criterion, join("reference", "app.kumiki"));
  expect(report.ok, failureDetail(report)).toBe(true);
});

// v6 asks for three changes to v4's reference, which it hands over as base.kumiki. The criteria it
// shares with v4 score what that program already did, so base.kumiki meets them; the others score
// the changes, and one it met would measure nothing.
const changeRequest = "v6-change-request";
const before = new Set(
  readdirSync(join(learningCost, "v4-project-management", "acceptance")).map((f) =>
    f.slice(0, -".scenario.json".length),
  ),
);
const v6Criteria = cases
  .filter((c) => c.task === changeRequest)
  .map(({ criterion }) => ({ criterion, kept: before.has(criterion) }));

it("finds the v6 criteria of both kinds", () => {
  expect(v6Criteria.filter((c) => c.kept).length).toBeGreaterThan(0);
  expect(v6Criteria.filter((c) => !c.kept).length).toBeGreaterThan(0);
});

it.each(v6Criteria)("v6 base.kumiki meets $criterion only if v4 has it ($kept)", async ({
  criterion,
  kept,
}) => {
  const report = await score(changeRequest, criterion, "base.kumiki");
  expect(report.ok, kept ? failureDetail(report) : "base.kumiki already does this").toBe(kept);
});
