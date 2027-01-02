// Install what the agents work with into a directory of its own, from this checkout:
//
//   node agent/install-tools.mjs <dir>
//
// <dir>/kumiki holds the CLI, packed from packages/* as it would be published, and <dir>/react the
// packages of edit-cost/react-workspace. Build the repository first. $BENCHMARK_TOOLS names <dir>
// to the benchmarks that need it.

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const packages = resolve(here, "..", "..");

const [dirArg] = process.argv.slice(2);
if (!dirArg) {
  console.error("Usage: install-tools.mjs <dir>");
  process.exit(2);
}
const dir = resolve(dirArg);

function run(command, args, cwd) {
  const { status } = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (status !== 0) process.exit(1);
}

const packs = join(dir, "packs");
for (const d of [packs, join(dir, "kumiki"), join(dir, "react")]) mkdirSync(d, { recursive: true });

const published = readdirSync(packages)
  .map((name) => join(packages, name))
  .filter((p) => !JSON.parse(readFileSync(join(p, "package.json"), "utf8")).private);
for (const p of published) run("pnpm", ["pack", "--pack-destination", packs], p);

writeFileSync(join(dir, "kumiki", "package.json"), '{ "name": "tools", "private": true }\n');
copyFileSync(
  join(here, "..", "edit-cost", "react-workspace", "package.json"),
  join(dir, "react", "package.json"),
);
const npm = ["install", "--no-audit", "--no-fund"];
run("npm", [...npm, ...readdirSync(packs).map((f) => join(packs, f))], join(dir, "kumiki"));
run("npm", npm, join(dir, "react"));
