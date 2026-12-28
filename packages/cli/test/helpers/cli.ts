import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { dirname, resolve } from "node:path";
import type { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const CLI_PATH = resolve(here, "../../src/kumiki.ts");

/** No loader: Node strips the sources' types itself, which `erasableSyntaxOnly` keeps possible. */
export const CLI_ARGV: readonly string[] = [CLI_PATH];

/**
 * The limit is for a child that hangs, not one that is slow: a CLI process takes seconds even when
 * every core is busy, so one still running after this long is stuck.
 */
export const CHILD_TIMEOUT_MS = 60_000;

/**
 * The budget of a test that runs `n` CLI processes one after another. spawnSync blocks the worker,
 * so vitest's timeout cannot interrupt a hung child: each child's own limit must fire first.
 */
export const spawns = (n: number): { timeout: number } => ({
  timeout: n * CHILD_TIMEOUT_MS + 10_000,
});
export const SPAWN: { timeout: number } = spawns(1);

/** The last lines a child wrote to `stream`, for the message that says it was stopped. */
function outputTail(stream: "stdout" | "stderr", text: string, lines = 20): string {
  const tail = text.trimEnd().split("\n").slice(-lines).join("\n");
  return tail === "" ? "" : `\n--- last ${lines} lines of ${stream}\n${tail}`;
}

export type CliResult = { stdout: string; stderr: string; out: string; code: number };

/** Variables a spawned CLI gets, over this process's own; `undefined` removes one it would inherit. */
export type ChildEnv = Record<string, string | undefined>;

/**
 * A spawned CLI's environment: `env` merged over `process.env`, where spawn's own `env` would
 * replace it. `KUMIKI_EPISODE_LOG` and `KUMIKI_SPEC_DIR` are not inherited, so a run a test spawns
 * never appends to a log the developer's shell names, nor reads another spec than the one the
 * CLI ships with; a test that wants either passes it in `env`.
 */
function childEnv(env: ChildEnv = {}): NodeJS.ProcessEnv {
  const merged: ChildEnv = {
    ...process.env,
    KUMIKI_EPISODE_LOG: undefined,
    KUMIKI_SPEC_DIR: undefined,
    ...env,
  };
  // Removed rather than emptied: set to anything, even "", NODE_DISABLE_COMPILE_CACHE still applies.
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
}

/**
 * Spawn the CLI with `args` and wait for it to exit, in the environment `childEnv` describes and in
 * `cwd` (this process's working directory by default). `maxBuffer` is the most it reads of each
 * stream, by default spawnSync's 1 MiB: a child that writes more is killed, and the call throws.
 */
export function runCli(
  args: readonly string[],
  options: { input?: string; env?: ChildEnv; cwd?: string; maxBuffer?: number } = {},
): CliResult {
  const res = spawnSync(process.execPath, [...CLI_ARGV, ...args], {
    encoding: "utf8",
    input: options.input,
    cwd: options.cwd,
    timeout: CHILD_TIMEOUT_MS,
    env: childEnv(options.env),
    ...(options.maxBuffer !== undefined ? { maxBuffer: options.maxBuffer } : {}),
  });
  if (res.error && "code" in res.error && res.error.code === "ETIMEDOUT") {
    throw new Error(
      `\`kumiki ${args.join(" ")}\` was stopped after ${CHILD_TIMEOUT_MS} ms, the time a test allows one CLI process${outputTail("stderr", res.stderr)}`,
    );
  }
  // A child that never started has no status; reporting it as a failure exit would satisfy `code: 1` assertions without the CLI having run.
  if (res.error) throw res.error;
  return {
    stdout: res.stdout,
    stderr: res.stderr,
    out: `${res.stdout}${res.stderr}`,
    // A child killed by a signal from outside has no status and no error: NaN equals no exit code.
    code: res.status ?? Number.NaN,
  };
}

/** `runCli` with the child's stdin written in `parts`, each after a pause of `pauseMs`. */
export async function runCliFedSlowly(
  args: readonly string[],
  parts: readonly string[],
  pauseMs: number,
): Promise<CliResult> {
  const child = spawn(process.execPath, [...CLI_ARGV, ...args], {
    timeout: CHILD_TIMEOUT_MS,
    env: childEnv(),
  });
  // A child that ends before it has read everything closes the pipe; its output says why.
  child.stdin.on("error", () => {});
  const ended = Promise.all([text(child.stdout), text(child.stderr), once(child, "close")]);
  for (const part of parts) {
    await pause(pauseMs);
    child.stdin.write(part);
  }
  child.stdin.end();
  const [stdout, stderr] = await ended;
  return { stdout, stderr, out: `${stdout}${stderr}`, code: child.exitCode ?? Number.NaN };
}

/** A CLI child left running by `spawnCli`. */
export type CliChild = {
  readonly args: readonly string[];
  /** Everything the child has written to stdout so far. */
  readonly stdout: string;
  /** Everything the child has written to stderr so far. */
  readonly stderr: string;
  /** How the child ended (`exited 1`, `exited SIGTERM`, `failed to start: …`); `undefined` while it runs. */
  readonly ended: string | undefined;
  /** Kill the child if it is still running, and resolve once it has exited. */
  stop(): Promise<void>;
};

/** How long `stop` waits after SIGTERM before it sends SIGKILL. */
const KILL_GRACE_MS = 5_000;

/**
 * Spawn the CLI with `args` for a verb that keeps running (`dev`, `test --watch`), in the
 * environment `childEnv` describes. Wait on its output with `waitFor`, and `stop` it in a
 * `finally`, so a failing test never leaves the child running.
 */
export function spawnCli(args: readonly string[], options: { env?: ChildEnv } = {}): CliChild {
  const child = spawn(process.execPath, [...CLI_ARGV, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    env: childEnv(options.env),
  });
  let stdout = "";
  let stderr = "";
  let ended: string | undefined;
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  child.on("error", (e) => {
    ended ??= `failed to start: ${e.message}`;
  });
  // `close` rather than `exit`: by then the child's output has all been read.
  child.on("close", (code, signal) => {
    ended ??= `exited ${signal ?? code}`;
  });
  return {
    args,
    get stdout() {
      return stdout;
    },
    get stderr() {
      return stderr;
    },
    get ended() {
      return ended;
    },
    async stop() {
      if (ended !== undefined || child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, "exit");
      child.kill();
      // A child that ignores SIGTERM would otherwise hold the test until vitest gives up on it.
      const force = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
      try {
        await exited;
      } finally {
        clearTimeout(force);
      }
    },
  };
}

/**
 * Wait until `done` holds. Fails with everything the child has written when it ends first, or
 * when `ms` passes; a test's timeout must leave room for each of its waits, so that the wait
 * fails with the child's output instead of vitest abandoning the test.
 */
export async function waitFor(
  cli: CliChild,
  done: () => boolean,
  what: string,
  ms: number = CHILD_TIMEOUT_MS,
): Promise<void> {
  const deadline = Date.now() + ms;
  while (!done()) {
    const why =
      cli.ended ?? (Date.now() > deadline ? `was still running after ${ms} ms` : undefined);
    if (why !== undefined) {
      throw new Error(
        `kumiki ${cli.args.join(" ")} ${why} before ${what}\n` +
          `--- stdout\n${cli.stdout}\n--- stderr\n${cli.stderr}`,
      );
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** How long a child's unread output must stop growing before `runNodeReadLate` reads it. */
const LATE_READ_QUIET_MS = 2_000;

/** What a late reader read, and whether the child had to wait for it. */
export type LateReadResult = CliResult & {
  /** The child was still running once its unread output stopped growing; false if it exited first. */
  waited: boolean;
};

/**
 * Spawn the CLI with `args` and read nothing of its output until it has exited: the reader of a
 * pipe that is slower than the CLI, as `runNodeReadLate` describes.
 */
export function runCliReadLate(args: readonly string[]): Promise<LateReadResult> {
  return runNodeReadLate([...CLI_ARGV, ...args], `kumiki ${args.join(" ")}`);
}

/**
 * Spawn Node with `argv`, in the environment `childEnv` describes, and read nothing of its output
 * until it has exited. A child that waits for its output to be read before it exits is read once
 * that output stops growing, so it can finish. On POSIX, where a pipe write is asynchronous, one
 * that exits without waiting leaves the reader only what the system had taken from it; on Windows
 * the write blocks, so the two read the same. `name` names the child in the error a hung one throws.
 */
export async function runNodeReadLate(
  argv: readonly string[],
  name: string,
): Promise<LateReadResult> {
  const child = spawn(process.execPath, [...argv], {
    stdio: ["ignore", "pipe", "pipe"],
    env: childEnv(),
  });
  const streams = [child.stdout, child.stderr];
  // A listener that reads nothing: without one, Node discards what is left unread on a stream once
  // the child exits.
  const hold = (): void => {};
  for (const stream of streams) stream.on("readable", hold);
  const state: { exited: boolean; code?: number; failed?: Error } = { exited: false };
  child.on("exit", () => {
    state.exited = true;
  });
  child.on("error", (e) => {
    state.failed = e;
  });
  // A child killed by a signal has no status: NaN equals no exit code.
  child.on("close", (code) => {
    state.code = code ?? Number.NaN;
  });
  const read = { stdout: "", stderr: "" };
  const deadline = Date.now() + CHILD_TIMEOUT_MS;
  const tick = async (): Promise<void> => {
    if (state.failed) throw state.failed;
    if (Date.now() > deadline) {
      child.kill("SIGKILL");
      const stdout = read.stdout + unreadOf(child.stdout);
      const stderr = read.stderr + unreadOf(child.stderr);
      throw new Error(
        `\`${name}\` was still running after ${CHILD_TIMEOUT_MS} ms${outputTail("stdout", stdout)}${outputTail("stderr", stderr)}`,
      );
    }
    await new Promise((r) => setTimeout(r, 20));
  };
  let waited = false;
  let unread = 0;
  let unreadSince = Date.now();
  while (!state.exited) {
    const now = child.stdout.readableLength + child.stderr.readableLength;
    if (now !== unread) {
      unread = now;
      unreadSince = Date.now();
    } else if (unread > 0 && Date.now() - unreadSince >= LATE_READ_QUIET_MS) {
      waited = true;
      break;
    }
    await tick();
  }
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    read.stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    read.stderr += chunk;
  });
  for (const stream of streams) {
    stream.removeListener("readable", hold);
    stream.resume();
  }
  while (state.code === undefined) await tick();
  const { stdout, stderr } = read;
  return { stdout, stderr, out: `${stdout}${stderr}`, code: state.code, waited };
}

/** What `stream` holds that nobody has read yet, taken out of it. */
function unreadOf(stream: Readable): string {
  const chunk: unknown = stream.read();
  return chunk === null ? "" : String(chunk);
}

/**
 * Spawn the CLI with `args`, the reading end of its stdout closed before it writes anything, as
 * when the reader has gone (`kumiki … | true`). Its stderr is read whole.
 */
export async function runCliStdoutClosed(args: readonly string[]): Promise<CliResult> {
  const child = spawn(process.execPath, [...CLI_ARGV, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    env: childEnv(),
  });
  child.stdout.destroy();
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  let stopped = false;
  const stop = setTimeout(() => {
    stopped = true;
    child.kill("SIGKILL");
  }, CHILD_TIMEOUT_MS);
  try {
    const [code]: unknown[] = await once(child, "close");
    if (stopped) {
      throw new Error(
        `\`kumiki ${args.join(" ")}\` was stopped after ${CHILD_TIMEOUT_MS} ms${outputTail("stderr", stderr)}`,
      );
    }
    // A child killed by a signal has no status: NaN equals no exit code.
    return { stdout: "", stderr, out: stderr, code: typeof code === "number" ? code : Number.NaN };
  } finally {
    clearTimeout(stop);
  }
}
