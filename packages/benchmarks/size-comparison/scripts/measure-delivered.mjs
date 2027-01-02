// What a browser downloads for the same app written in React and in Kumiki, each as one script
// built for production: React with its router through esbuild, Kumiki through `kumiki build
// --bundle`. Styles count on both sides, React's in a file of their own.
//
//   tsx size-comparison/scripts/measure-delivered.mjs
//
// The runtime must be built (`pnpm --filter @kumikijs/runtime build`).

import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { measureApp } from "../../bundle-size/measure.mjs";
import { sizes } from "../../bundle-size/report.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..", "..", "..");
const apps = resolve(here, "..", "..", "edit-cost", "apps");
const board = resolve(here, "..", "..", "learning-cost", "v6-change-request", "base.kumiki");

const PAIRS = {
  todomvc: join(apps, "todomvc", "kumiki", "app.kumiki"),
  "project-board": board,
};

async function reactSizes(name) {
  const { outputFiles } = await build({
    entryPoints: [join(apps, name, "react", "src", "main.tsx")],
    bundle: true,
    minify: true,
    write: false,
    outdir: "out",
    format: "esm",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  // Each file is its own response, so each is compressed on its own.
  const per = outputFiles.map((f) => sizes(f.contents));
  const total = (k) => per.reduce((sum, s) => sum + s[k], 0);
  return { raw: total("raw"), gzip: total("gzip"), brotli: total("brotli") };
}

console.log("| App | Language | Raw | gzip | brotli |\n|---|---|---:|---:|---:|");
for (const [name, path] of Object.entries(PAIRS)) {
  const react = await reactSizes(name);
  const { bundle: kumiki } = measureApp(repo, { name, path });
  for (const [language, { raw, gzip, brotli }] of Object.entries({ kumiki, react })) {
    const cells = [raw, gzip, brotli].map((n) => n.toLocaleString("en-US"));
    console.log(`| ${name} | ${language} | ${cells.join(" | ")} |`);
  }
  console.log(`| ${name} | React ÷ Kumiki | | ${(react.gzip / kumiki.gzip).toFixed(2)}× | |`);
}
