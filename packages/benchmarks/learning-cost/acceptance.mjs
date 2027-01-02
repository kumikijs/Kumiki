// Score each recorded output against its task's acceptance criteria: one scenario per criterion,
// in vN-*/acceptance/, which the model never sees. A criterion passes when its scenario passes
// on a fresh mount; an output that does not build, or a run that wrote none, passes none.
//
//   tsx learning-cost/acceptance.mjs [task-dir ...]
//
// Prints a table and writes vN-*/results/acceptance.json, with why each failed criterion failed.
// A task whose reference solution misses a criterion is not scored, and the script exits 1: the
// fault is the harness's or the criterion's, not an output's. So is a throw, which stops the run.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readCriteria } from "./criteria.mjs";
import { failures } from "./score-program.mjs";

const here = dirname(fileURLToPath(import.meta.url));

const taskDirs = (
  process.argv.length > 2
    ? process.argv.slice(2)
    : readdirSync(here).filter((d) => /^v\d+-/.test(d))
).map((d) => join(here, basename(d)));

for (const task of taskDirs) {
  const acDir = join(task, "acceptance");
  if (!existsSync(acDir)) continue;
  const criteria = readCriteria(acDir);
  const result = {};
  // reference/app.kumiki proves the criteria can all be met; it is scored first, like an output.
  // Each run is a results/ directory: the vendor's name, with -toolchain for a run that had the CLI.
  const resultsDir = join(task, "results");
  const runs = existsSync(resultsDir)
    ? readdirSync(resultsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
    : [];
  const reference = join(task, "reference", "app.kumiki");
  const outputs = [
    ...(existsSync(reference) ? [["Reference", reference]] : []),
    ...runs.map((r) => [r, join(resultsDir, r, "output.kumiki")]),
  ];
  let unscored = false;
  for (const [vendor, file] of outputs) {
    // A run that wrote nothing scores like one whose program does not build.
    const failed = await failures(existsSync(file) ? readFileSync(file, "utf8") : null, criteria);
    const missed = Object.keys(failed).length;
    if (vendor === "Reference" && missed > 0) {
      console.error(`${basename(task)}: the reference misses ${missed}, so it is not scored:`);
      console.error(JSON.stringify(failed, null, 2));
      process.exitCode = 1;
      unscored = true;
      break;
    }
    result[vendor] = { passed: criteria.length - missed, total: criteria.length, failed };
    const names = missed > 0 ? `  failed: ${Object.keys(failed).join(", ")}` : "";
    console.log(
      `${basename(task).padEnd(24)} ${vendor.padEnd(17)} ${result[vendor].passed}/${criteria.length}${names}`,
    );
  }
  if (unscored) continue;
  mkdirSync(resultsDir, { recursive: true });
  writeFileSync(join(resultsDir, "acceptance.json"), `${JSON.stringify(result, null, 2)}\n`);
}
