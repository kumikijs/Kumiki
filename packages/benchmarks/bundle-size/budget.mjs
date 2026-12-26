// Fail when an app's gzipped `--bundle` build is over the bytes `budget.json` allows it.
//
//   node bundle-size/budget.mjs <head.json>
//
// The file is a `measure.mjs --out` report.

import { readFileSync } from "node:fs";
import { overBudget } from "./report.mjs";

const [reportPath] = process.argv.slice(2);
if (!reportPath) {
  console.error("Usage: node bundle-size/budget.mjs <head.json>");
  process.exit(2);
}
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const over = overBudget(read(reportPath), read(new URL("budget.json", import.meta.url)));
for (const line of over) console.error(line);
if (over.length > 0) {
  console.error("Make it smaller, or raise its budget: see packages/benchmarks/README.md.");
  process.exit(1);
}
