// Run one vendor's model on one task, in a fresh workspace that holds only what the track allows,
// and record the program it wrote:
//
//   node learning-cost/run.mjs <task-dir> <Claude|GPT|Gemini> <spec|toolchain>
//
// - spec: task-spec.md and the spec documents only. There is no compiler, so the program is
//   written in one pass.
// - toolchain: the same, plus the Kumiki CLI, which the agent may run as often as it likes: check,
//   build, smoke, run and test, and skills, explain and spec to read the docs the CLI ships.
//
// Every model works through the same harness (../agent/): one shell tool in a sandbox with no
// network. $BENCHMARK_TOOLS is the directory agent/install-tools.mjs installed the CLI in.
//
// A task with a base.kumiki is a change request: the workspace's app.kumiki starts as that file.
// The result goes to vN-*/results/<Vendor>[-toolchain]/: output.kumiki, and run.json with every
// command the agent ran, the tokens they took and, on the toolchain track, the CLI's version. The
// transcript stays beside the workspace, whose path is printed. A run that fails on the way leaves
// the recorded result as it was; that, a timeout or a run that wrote nothing exits 1.

import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { converse, costOf } from "../agent/models.mjs";
import { openWorkspace, runTurn } from "../agent/session.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const specDir = resolve(here, "..", "..", "..", "docs", "spec");

const MODELS = { Claude: "claude-sonnet-5-6", GPT: "gpt-6.2-sol", Gemini: "gemini-4-hydrogen" };
const EFFORT = "high";
const TRACKS = ["spec", "toolchain"];

const [taskArg, vendor, track] = process.argv.slice(2);
if (!taskArg || !(vendor in MODELS) || !TRACKS.includes(track)) {
  console.error(
    `Usage: node run.mjs <task-dir> <${Object.keys(MODELS).join("|")}> <${TRACKS.join("|")}>`,
  );
  process.exit(2);
}
const task = join(here, basename(taskArg));
const base = join(task, "base.kumiki");
const changes = existsSync(base);
const toolchain = track === "toolchain";
const label = toolchain ? `${vendor}-toolchain` : vendor;
const model = MODELS[vendor];

// The toolchain track is held to the 30 minutes its prompt states; the spec track's limit only
// stops a session that never ends.
const TIMEOUT_MS = (toolchain ? 30 : 45) * 60_000;

/** The installed CLI, or a toolchain with nothing in it. */
function toolsFor(track) {
  if (track === "toolchain") {
    if (process.env.BENCHMARK_TOOLS) return join(process.env.BENCHMARK_TOOLS, "kumiki");
    console.error("Set $BENCHMARK_TOOLS to the directory agent/install-tools.mjs installed in");
    process.exit(2);
  }
  const none = mkdtempSync(join(tmpdir(), "no-tools-"));
  mkdirSync(join(none, "node_modules"));
  return none;
}

const tools = toolsFor(track);
const { dir: ws, execute, read } = openWorkspace(`learning-cost-${basename(task)}-${label}`, tools);
mkdirSync(join(ws, "spec"));
for (const f of readdirSync(specDir).filter((f) => f.endsWith(".md"))) {
  copyFileSync(join(specDir, f), join(ws, "spec", f));
}
copyFileSync(join(task, "task-spec.md"), join(ws, "task-spec.md"));
if (changes) copyFileSync(base, join(ws, "app.kumiki"));

const system =
  "You are a coding agent. You work in /work through one tool, `bash`, which runs a command in a new shell there. There is no network, and nobody answers questions.";
const prompt = [
  "You are taking part in an experiment that measures how well an LLM writes code in Kumiki, a new DSL for web apps, from its documentation. Kumiki is not in your training data.",
  "",
  "/work holds:",
  "- task-spec.md: the task. Read it first.",
  "- spec/: the Kumiki specification. language.md and stdlib.md are the core; read the others the task needs.",
  ...(changes ? ["- app.kumiki: the program the task asks you to change."] : []),
  "",
  "Rules:",
  ...(toolchain
    ? [
        "- The Kumiki CLI is installed. Use it as often as you like: `kumiki skills` lists its skills (start with `kumiki skills get author`), `kumiki explain <code>` explains a diagnostic, and `check`, `build`, `smoke`, `run` and `test` tell you whether what you wrote works. You may write your own scenario files.",
        "- Besides the CLI, run only commands that read or write files in /work.",
        "- You have 30 minutes.",
      ]
    : [
        "- There is no Kumiki compiler here. Write the program from the documentation in one pass, then stop.",
        "- Run only commands that read files in /work or write the program.",
      ]),
  "- Do not use TypeScript or JSX syntax.",
  "",
  changes
    ? "Edit /work/app.kumiki in place. It must stay pure Kumiki: no markdown fences, XML tags or commentary outside Kumiki comments."
    : "Write the program to /work/app.kumiki: pure Kumiki, with no markdown fences, XML tags or commentary outside Kumiki comments.",
  "",
  'When you are done, reply with one line of JSON: {"self_confidence": "high|med|low", "notable_uncertainties": ["..."]}',
].join("\n");

const transcript = `${ws}.jsonl`;
console.log(`workspace: ${ws}`);
const log = (entry) => appendFileSync(transcript, `${JSON.stringify(entry)}\n`);
log({ task: basename(task), model, effort: EFFORT, track, system, prompt });

const commands = [];
const started = Date.now();
const { usage, replies, ended } = await runTurn(converse(model, system, EFFORT), prompt, execute, {
  stop: () => Date.now() - started > TIMEOUT_MS,
  onReply: (entry) => {
    log(entry);
    commands.push(...entry.calls.map((c) => c.command ?? ""));
  },
});

/** A command that writes a file holds the file, which output.kumiki has already. */
const MAX_RECORDED_CHARS = 400;
const recorded = commands.map((c) =>
  c.length > MAX_RECORDED_CHARS ? `${c.slice(0, MAX_RECORDED_CHARS)}…` : c,
);

/** How many times each `kumiki` verb appears among the commands. */
const kumikiCalls = {};
for (const [, verb] of commands.join("\n").matchAll(/(?<![.\w])kumiki\s+([a-z]+)/g)) {
  kumikiCalls[verb] = (kumikiCalls[verb] ?? 0) + 1;
}
const program = read("app.kumiki");
const wrote = program !== null && (!changes || program !== readFileSync(base, "utf8"));
const cliVersion = () =>
  JSON.parse(readFileSync(join(tools, "node_modules", "@kumikijs", "cli", "package.json"), "utf8"))
    .version;
const run = {
  vendor,
  model,
  effort: EFFORT,
  track,
  ...(toolchain && { cli: cliVersion() }),
  durationMs: Date.now() - started,
  timedOut: !ended,
  wrote,
  replies,
  usage,
  usd: Number(costOf(model, usage).toFixed(4)),
  ...(toolchain && { kumikiCalls }),
  commands: recorded,
};
const { commands: _, ...shown } = run;
console.log(JSON.stringify(shown));

const out = join(task, "results", label);
mkdirSync(out, { recursive: true });
// A run that wrote nothing leaves no output behind, rather than the previous run's.
if (wrote) writeFileSync(join(out, "output.kumiki"), program);
else rmSync(join(out, "output.kumiki"), { force: true });
writeFileSync(join(out, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
if (!ended || !wrote) {
  console.error(ended ? "the agent wrote no program" : "the agent ran out of time");
  process.exitCode = 1;
}
