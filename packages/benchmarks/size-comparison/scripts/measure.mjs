// Compare LOC / character / token counts between the Kumiki source and the
// equivalent React implementation, for a one-file app and for one of some 30
// files. Tokenizes with cl100k_base (GPT-4 family) and o200k_base (GPT-4o
// family) for two reference points.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encode as encodeCl100k } from "gpt-tokenizer/encoding/cl100k_base";
import { encode as encodeO200k } from "gpt-tokenizer/encoding/o200k_base";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "..");

function loc(text) {
  let total = 0;
  let blank = 0;
  let comment = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    total++;
    if (line === "") {
      blank++;
      continue;
    }
    if (line.startsWith("//") || line.startsWith("#") || line.startsWith("*")) {
      comment++;
    }
  }
  return { total, blank, comment, code: total - blank - comment };
}

function collect(paths) {
  let buf = "";
  for (const p of paths) buf += `${readFileSync(p, "utf8")}\n`;
  return buf;
}

function measure(label, paths) {
  const combined = collect(paths);
  const lines = loc(combined);
  return {
    label,
    files: paths.length,
    chars: combined.length,
    locTotal: lines.total,
    locCode: lines.code,
    cl100k: encodeCl100k(combined).length,
    o200k: encodeO200k(combined).length,
  };
}

function render(rows) {
  const headers = ["label", "files", "chars", "loc-total", "loc-code", "cl100k", "o200k"];
  const widths = headers.map((h) => h.length);
  for (const r of rows) {
    widths[0] = Math.max(widths[0], r.label.length);
    widths[1] = Math.max(widths[1], String(r.files).length);
    widths[2] = Math.max(widths[2], String(r.chars).length);
    widths[3] = Math.max(widths[3], String(r.locTotal).length);
    widths[4] = Math.max(widths[4], String(r.locCode).length);
    widths[5] = Math.max(widths[5], String(r.cl100k).length);
    widths[6] = Math.max(widths[6], String(r.o200k).length);
  }
  const pad = (s, w) => String(s).padEnd(w);
  const line = (cols) => cols.map((c, i) => pad(c, widths[i])).join("  ");
  const sep = widths.map((w) => "-".repeat(w)).join("  ");
  const out = [line(headers), sep];
  for (const r of rows) {
    out.push(line([r.label, r.files, r.chars, r.locTotal, r.locCode, r.cl100k, r.o200k]));
  }
  return out.join("\n");
}

const BOARD = resolve(ROOT, "../edit-cost/apps/project-board/react/src");

/** Every source of the React app but the entry that mounts it, which the Kumiki side has no like of. */
const boardSources = readdirSync(BOARD, { recursive: true })
  .filter((f) => /\.(tsx?|css)$/.test(f) && f !== "main.tsx")
  .sort()
  .map((f) => join(BOARD, f));

const PAIRS = {
  todomvc: {
    kumiki: [resolve(ROOT, "../../examples/apps/02-todomvc/app.kumiki")],
    react: [resolve(ROOT, "todomvc-react/src/App.tsx")],
  },
  "project-board": {
    kumiki: [resolve(ROOT, "../learning-cost/v6-change-request/base.kumiki")],
    react: boardSources,
  },
};

const rows = Object.entries(PAIRS).map(([app, { kumiki, react }]) => [
  measure(`${app}: kumiki`, kumiki),
  measure(`${app}: react`, react),
]);
console.log(render(rows.flat()));

console.log("\nReact / Kumiki ratios:");
for (const [i, app] of Object.keys(PAIRS).entries()) {
  const [kumiki, react] = rows[i];
  const ratios = ["chars", "locCode", "cl100k", "o200k"].map(
    (k) => `${k} ${(react[k] / kumiki[k]).toFixed(2)}x`,
  );
  console.log(`  ${app}: ${ratios.join("  ")}`);
}
