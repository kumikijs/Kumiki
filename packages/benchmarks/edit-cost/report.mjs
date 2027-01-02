// Read the sessions run.mjs wrote and record what they cost:
//
//   tsx edit-cost/report.mjs <transcripts>     read them, write results.json, print the tables
//   tsx edit-cost/report.mjs                   print the tables of results.json
//
// A session's transcript is some 100 KB, so results.json keeps what the tables need of each: the
// tokens, their price, the criteria met, and what the commands printed and did.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encode } from "gpt-tokenizer/encoding/o200k_base";
import { costOf, MODELS } from "../agent/models.mjs";
import { readApp } from "./app.mjs";
import { byOrigin, editsOf, emptyRequest, endOf } from "./transcript.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const RESULTS = join(here, "results.json");

const textOf = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => readFileSync(join(e.parentPath, e.name), "utf8"))
    .join("\n");

/** The documentation the agents had: the spec and the skills in the CLI they ran. */
const docsIn = (tools) =>
  ["spec", "skills"]
    .map((d) => textOf(join(tools, "kumiki", "node_modules", "@kumikijs", "cli", "dist", d)))
    .join("\n");

const rounded = (n) => Number(n.toFixed(5));

function readSession(path, docs) {
  const [head, ...lines] = readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  const { app, setup, model, run, attempt = 1 } = head;
  const source = readApp(app)[setup.split("-")[0]];
  // What the agent writes joins the program, so reading its own change back counts as that.
  let program = source.endsWith(".kumiki") ? readFileSync(source, "utf8") : textOf(source);
  const requests = [];
  // What a command prints goes to the cache with the next reply, and every later one reads it back.
  const price = MODELS[model];
  let later = lines.filter((l) => l.reply).length;
  for (const line of lines) {
    if (line.request) requests.push(emptyRequest(line.request));
    const request = requests.at(-1);
    if (line.reply) {
      later--;
      const rate = later > 0 ? (price.write + price.cached * (later - 1)) / 1e6 : 0;
      request.replies = line.reply;
      for (const kind of Object.keys(request.usage)) request.usage[kind] += line.usage[kind];
      for (const [i, { command }] of line.calls.entries()) {
        const edits = editsOf(command ?? "");
        for (const kind of Object.keys(edits)) if (edits[kind]) request.edits[kind]++;
        program += `\n${command}`;
        for (const [origin, text] of Object.entries(
          byOrigin(line.results[i].output, docs, program),
        )) {
          const tokens = encode(text).length;
          request.printed[origin] += tokens;
          request.reading[origin] += tokens * rate;
        }
      }
    }
    if (line.scored) {
      const { passed, total, failed, stopped } = line;
      Object.assign(
        request,
        { passed, total, failed: Object.keys(failed) },
        stopped && { stopped },
      );
    }
  }
  for (const r of requests) {
    r.usd = rounded(costOf(model, r.usage));
    for (const origin of Object.keys(r.reading)) r.reading[origin] = rounded(r.reading[origin]);
  }
  const { criteriaAfter, requests: changes } = readApp(app);
  const asked = changes.map(({ name }, i) => ({
    name,
    criteria: criteriaAfter(i + 1).map((c) => c.name),
  }));
  return { app, setup, model, run, attempt, ...endOf(requests, asked) };
}

const [transcripts] = process.argv.slice(2);
if (transcripts) {
  if (!process.env.BENCHMARK_TOOLS) {
    console.error(
      "Set $BENCHMARK_TOOLS to the directory the sessions' toolchains are installed in",
    );
    process.exit(2);
  }
  const docs = docsIn(process.env.BENCHMARK_TOOLS);
  const sessions = readdirSync(transcripts)
    .filter((f) => f.endsWith(".jsonl"))
    .sort()
    .map((f) => readSession(join(transcripts, f), docs));
  const brokeOff = sessions.filter((s) => s.end === "broke off");
  for (const { app, setup, model, run } of brokeOff) {
    console.error(`left out, broke off: ${app} ${setup} ${model} ${run}`);
  }
  const ended = sessions.filter((s) => !brokeOff.includes(s));
  writeFileSync(RESULTS, `${JSON.stringify(ended, null, 2)}\n`);
}

const sessions = JSON.parse(readFileSync(RESULTS, "utf8"));
const distinct = (key) => [...new Set(sessions.map((s) => s[key]))];
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const count = (n) => Math.round(n).toLocaleString("en-US");
const table = (head, rows) =>
  [head, head.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");

const EVERY_MODEL = "every model";
const ORIGINS = ["docs", "program", "tools"];

/** One row for every app, model and setup, made from its sessions, and one for the models together. */
const rowsOf = (cells) =>
  distinct("app").flatMap((app) =>
    [...distinct("model"), EVERY_MODEL].flatMap((model) =>
      distinct("setup").flatMap((setup) => {
        const runs = sessions.filter(
          (s) => s.app === app && [s.model, EVERY_MODEL].includes(model) && s.setup === setup,
        );
        return runs.length > 0 ? [[app, model, setup, ...cells(runs)]] : [];
      }),
    ),
  );
const total = (session, of) => session.requests.reduce((sum, r) => sum + of(r), 0);
const meanOf = (runs, of) => mean(runs.map((s) => total(s, of)));

console.log("Per session, the mean of its runs\n");
console.log(
  table(
    [
      "App",
      "Model",
      "Setup",
      "Runs",
      "Stopped",
      "New input",
      "Cached input",
      "Output",
      "USD",
      "USD range",
      "Replies",
      "Requests met",
    ],
    rowsOf((runs) => {
      const usd = runs.map((s) => total(s, (r) => r.usd));
      return [
        runs.length,
        runs.filter((s) => s.end === "stopped").length,
        count(meanOf(runs, (r) => r.usage.input + r.usage.write)),
        count(meanOf(runs, (r) => r.usage.cached)),
        count(meanOf(runs, (r) => r.usage.output)),
        mean(usd).toFixed(3),
        `${Math.min(...usd).toFixed(3)}–${Math.max(...usd).toFixed(3)}`,
        meanOf(runs, (r) => r.replies).toFixed(1),
        `${runs.flatMap((s) => s.requests).filter((r) => r.passed === r.total).length}/${runs.flatMap((s) => s.requests).length}`,
      ];
    }),
  ),
);

console.log(
  "\nWhat the commands printed (o200k tokens, and USD to read it for the rest of the session), and how they changed the source\n",
);
console.log(
  table(
    [
      "App",
      "Model",
      "Setup",
      "Docs",
      "Program",
      "Tools",
      "Docs USD",
      "Program USD",
      "Tools USD",
      "CLI edits",
      "Files written whole",
    ],
    rowsOf((runs) => [
      ...ORIGINS.map((o) => count(meanOf(runs, (r) => r.printed[o]))),
      ...ORIGINS.map((o) => meanOf(runs, (r) => r.reading[o]).toFixed(3)),
      ...["cli", "whole"].map((m) => meanOf(runs, (r) => r.edits[m]).toFixed(1)),
    ]),
  ),
);

console.log("\nMean USD of each request\n");
for (const app of distinct("app")) {
  const names = readApp(app).requests.map((r) => r.name);
  console.log(
    `${table(
      ["App", "Model", "Setup", ...names],
      rowsOf((runs) =>
        names.map((n) =>
          mean(runs.map((s) => s.requests.find((r) => r.name === n)?.usd)).toFixed(3),
        ),
      ).filter((row) => row[0] === app),
    )}\n`,
  );
}
