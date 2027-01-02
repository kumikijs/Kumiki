// What every benchmark that lets an agent work has in common: a workspace on disk, a shell in it
// that the agent's commands run in, and the exchange of replies and results until the agent ends
// its turn.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SANDBOX = join(dirname(fileURLToPath(import.meta.url)), "sandbox.sh");
const COMMAND_SECONDS = 120;
/** What a command may put into the conversation, about what a coding agent's shell tool lets by. */
const MAX_OUTPUT_CHARS = 30_000;

/**
 * An empty workspace whose commands find the packages installed in `toolchain`, a directory with a
 * `node_modules`. `run` runs a command there with any directory as /tools, and `execute` runs one
 * the agent asked for, for at most `seconds`, and gives what the agent gets to see.
 */
export function openWorkspace(name, toolchain, seconds = COMMAND_SECONDS) {
  const dir = mkdtempSync(join(tmpdir(), `${name}-`));
  const scratch = mkdtempSync(join(tmpdir(), `${name}-tmp-`));
  // A directory of links, not one link: Vite writes its own files beside the packages.
  mkdirSync(join(dir, "node_modules"));
  for (const entry of readdirSync(join(toolchain, "node_modules"))) {
    symlinkSync(`/tools/node_modules/${entry}`, join(dir, "node_modules", entry));
  }
  const node = resolve(process.execPath, "..", "..");
  const run = (tools, seconds, command) =>
    spawnSync(SANDBOX, [dir, scratch, node, tools, String(seconds), command], {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "pipe"],
    });
  const execute = (command) => {
    if (command === null) return "error: the call has no `command`";
    const { status, signal, stdout, stderr } = run(toolchain, seconds, `exec 2>&1\n${command}`);
    const shown = clipped(stdout + stderr);
    if (status === 124 || signal) return `${shown}\n[stopped after ${seconds} seconds]`;
    return status === 0 ? shown || "(no output)" : `${shown}\n[exit code ${status}]`;
  };
  return { dir, scratch, run, execute };
}

const clipped = (text) =>
  text.length > MAX_OUTPUT_CHARS
    ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n[cut: ${text.length - MAX_OUTPUT_CHARS} more characters]`
    : text;

/**
 * Say `text` and run what the agent asks for until it ends its turn, or until `stop` says to.
 * `onReply` gets every reply with the results of its commands.
 */
export async function runTurn(conversation, text, execute, { stop, onReply }) {
  const usage = { input: 0, write: 0, cached: 0, output: 0 };
  let replies = 0;
  let reply = await conversation.say(text);
  for (;;) {
    replies++;
    for (const kind of Object.keys(usage)) usage[kind] += reply.usage[kind];
    const results = reply.calls.map(({ id, command }) => ({ id, output: execute(command) }));
    onReply({ reply: replies, usage: reply.usage, calls: reply.calls, results });
    if (results.length === 0) return { usage, replies, ended: true };
    if (stop(replies)) return { usage, replies, ended: false };
    reply = await conversation.answer(results);
  }
}
