// Score a workspace against its app's acceptance criteria, and print what it misses as JSON:
//
//   tsx edit-cost/score.mjs <app> <kumiki|react> <workspace> <requests made>
//
// Both languages meet the same criteria, the same scenario files driven through the DOM.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { failures as kumikiFailures } from "../learning-cost/score-program.mjs";
import { readApp } from "./app.mjs";
import { bundleReact, runReactScenario } from "./react-scenario.mjs";

const nodeModules = join(dirname(fileURLToPath(import.meta.url)), "..", "node_modules");

async function reactFailures(src, criteria) {
  const { code, error } = await bundleReact(src, nodeModules);
  if (error) return Object.fromEntries(criteria.map((c) => [c.name, [error]]));
  const failed = {};
  for (const c of criteria) {
    const steps = await runReactScenario(code, c.scenario);
    if (steps.length > 0) failed[c.name] = steps;
  }
  return failed;
}

const [app, language, workspace, done] = process.argv.slice(2);
const criteria = readApp(app).criteriaAfter(Number(done));
const program = join(workspace, "app.kumiki");
const failed =
  language === "react"
    ? await reactFailures(join(workspace, "src"), criteria)
    : await kumikiFailures(existsSync(program) ? readFileSync(program, "utf8") : null, criteria);
console.log(
  JSON.stringify({
    passed: criteria.length - Object.keys(failed).length,
    total: criteria.length,
    failed,
  }),
);
process.exit(0);
