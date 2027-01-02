// Let an agent make an app's change requests, one after the other in one session, and record what
// each of them cost:
//
//   tsx edit-cost/run.mjs <app> <setup> <model> <run number>
//
// A setup is a language and what the project asks of a change:
//   react         nothing
//   react-tests   a test that drives the change, as the Kumiki skill asks for a scenario
//   kumiki        what the skill says, as users install it
//   kumiki-cli    the same, and to read and change one definition at a time with the CLI's verbs
//
// The agent has one tool, a shell in a workspace that holds the app and its toolchain, so how it
// reads and edits the source is its own choice. After each request the workspace is scored
// against the app's acceptance criteria, which the agent never sees.
//
// $BENCHMARK_TOOLS is the directory ../agent/install-tools.mjs installed the toolchains in. The
// session is written to $EDIT_COST_TRANSCRIPTS as it runs, one JSON object a line, and report.mjs
// reads the sessions there.

import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { converse, costOf, MODELS } from "../agent/models.mjs";
import { openWorkspace, runTurn } from "../agent/session.mjs";
import { appNames, readApp } from "./app.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..", "..");
const NOTES = {
  react: null,
  "react-tests":
    "Project note: a change is done when a test that drives it through the DOM passes. Keep the tests beside the source, in `src/`, and run them with `npm test` (Vitest, happy-dom and Testing Library are installed).",
  kumiki: null,
  "kumiki-cli":
    "Project note: do not print the whole program. Find the definitions a change touches with `kumiki list` and `kumiki refs`, read them with `kumiki view`, and change them with `kumiki patch apply`, `replace`, `add` and `remove`.",
};
const SETUPS = Object.keys(NOTES);

const [appName, setup, model, run] = process.argv.slice(2);
if (!appNames().includes(appName) || !SETUPS.includes(setup) || !(model in MODELS) || !run) {
  console.error(`Usage: run.mjs <app> <${SETUPS.join("|")}> <model> <run number>`);
  console.error(`apps: ${appNames().join(", ")}; models: ${Object.keys(MODELS).join(", ")}`);
  process.exit(2);
}
const { BENCHMARK_TOOLS: tools, EDIT_COST_TRANSCRIPTS: transcripts } = process.env;
if (!tools || !transcripts) {
  console.error("Set $BENCHMARK_TOOLS to the directory the toolchains are installed in, and");
  console.error("$EDIT_COST_TRANSCRIPTS to the one the session is written to");
  process.exit(2);
}

/** A request that takes more replies than this is stopped, and the session with it. */
const MAX_REPLIES = 60;
const SCORE_SECONDS = 300;

const app = readApp(appName);
const language = setup.split("-")[0];
const workspace = openWorkspace(`edit-cost-${appName}-${language}`, join(tools, language));
if (language === "react") {
  cpSync(join(here, "react-workspace"), workspace.dir, { recursive: true });
  cpSync(app.react, join(workspace.dir, "src"), { recursive: true });
} else {
  copyFileSync(app.kumiki, join(workspace.dir, "app.kumiki"));
}

/** What the workspace meets, scored by this checkout in the same sandbox the agent works in. */
function score(done) {
  const { stdout, stderr } = workspace.run(
    repo,
    SCORE_SECONDS,
    "node --import /tools/packages/benchmarks/node_modules/tsx/dist/loader.mjs " +
      `/tools/packages/benchmarks/edit-cost/score.mjs ${appName} ${language} /work ${done}`,
  );
  const report = stdout.trim().split("\n").at(-1);
  if (!report?.startsWith("{")) throw new Error(`the scorer failed:\n${stdout}${stderr}`);
  return JSON.parse(report);
}

const skill = readFileSync(join(repo, "skills", "kumiki", "SKILL.md"), "utf8").replace(
  /^---\n.*?\n---\n/s,
  "",
);
const system = [
  "You are a coding agent. You work on a web app in /work through one tool, `bash`, which runs a command in a new shell there. There is no network, and nobody answers questions: make the change the user asks for, check your work, and end your turn with one short sentence.",
  ...(language === "kumiki" ? [`The project has this skill installed:\n\n${skill}`] : []),
  ...(NOTES[setup] ? [NOTES[setup]] : []),
].join("\n\n");
const INTRODUCTIONS = {
  kumiki: `The app in /work is ${app.title}, written in Kumiki. The \`kumiki\` command is installed.`,
  react: `The app in /work is ${app.title}, written in React and TypeScript. \`npm run build\` type-checks and bundles it.`,
};

mkdirSync(transcripts, { recursive: true });
const id = `${appName}-${setup}-${model}-${run}`;
const transcript = join(transcripts, `${id}.jsonl`);
const log = (entry) => appendFileSync(transcript, `${JSON.stringify(entry)}\n`);
// A session that broke off is run again in its place, and the record says it was.
const before = existsSync(transcript) ? readFileSync(transcript, "utf8").split("\n")[0] : "";
const attempt = before ? (JSON.parse(before).attempt ?? 1) + 1 : 1;
writeFileSync(transcript, "");
log({ app: appName, setup, model, run: Number(run), attempt, system });

const conversation = converse(model, system);
for (const [i, request] of app.requests.entries()) {
  const text = i === 0 ? `${INTRODUCTIONS[language]}\n\n${request.text}` : request.text;
  log({ request: request.name, text });
  const { usage, replies, ended } = await runTurn(conversation, text, workspace.execute, {
    stop: (replies) => replies === MAX_REPLIES,
    onReply: log,
  });
  const { passed, total, failed } = score(i + 1);
  log({ scored: request.name, passed, total, failed, stopped: !ended });
  const { input, write, cached, output } = usage;
  console.log(
    `${id} ${request.name}: ${passed}/${total}, ${replies} replies, new ${input + write}, cached ${cached}, out ${output}, $${costOf(model, usage).toFixed(4)}`,
  );
  if (!ended) break;
}
