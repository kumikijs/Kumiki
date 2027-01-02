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
import { bundleReact, reactFailures } from "./react-scenario.mjs";

const nodeModules = join(dirname(fileURLToPath(import.meta.url)), "..", "node_modules");

const [app, language, workspace, done] = process.argv.slice(2);
const criteria = readApp(app).criteriaAfter(Number(done));
const program = join(workspace, "app.kumiki");
const failed =
  language === "react"
    ? await reactFailures(await bundleReact(join(workspace, "src"), nodeModules), criteria)
    : await kumikiFailures(existsSync(program) ? readFileSync(program, "utf8") : null, criteria);
console.log(
  JSON.stringify({
    passed: criteria.length - Object.keys(failed).length,
    total: criteria.length,
    failed,
  }),
);
process.exit(0);
