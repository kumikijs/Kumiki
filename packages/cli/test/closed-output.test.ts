import { spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, existsSync, openSync } from "node:fs";
import { dirname } from "node:path";
import { text } from "node:stream/consumers";
import { describe, expect, it } from "vitest";
import { type ChildEnv, CLI_ARGV, SPAWN } from "./helpers/cli.ts";
import { APP_A, seed } from "./helpers/files.ts";

/** More than a pipe holds, so that a run is still writing when its reader leaves. */
const LINES = 20_000;

/** Runs the CLI with a reader that leaves with the first of the output, as `head` does. */
async function readStart(args: readonly string[], env: ChildEnv = {}) {
  const child = spawn(process.execPath, [...CLI_ARGV, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...env } as NodeJS.ProcessEnv,
  });
  const ended = Promise.all([once(child, "close"), text(child.stderr)]);
  const [first] = (await once(child.stdout, "data")) as [Buffer];
  child.stdout.destroy();
  const [[code], stderr] = await ended;
  return { code, stderr, line: first.toString().split("\n")[0] };
}

const specDir = (): string =>
  dirname(seed(`# 1.1 Long\n\n${"A line of the page.\n".repeat(LINES)}`, "long.md"));

describe("a run whose reader leaves early", () => {
  it("ends as it would have, with nothing on stderr", SPAWN, async () => {
    expect(await readStart(["spec", "long"], { KUMIKI_SPEC_DIR: specDir() })).toEqual({
      code: 0,
      stderr: "",
      line: "# 1.1 Long",
    });
  });

  it("keeps the exit code of what it found", SPAWN, async () => {
    const reducers = Array.from(
      { length: 800 },
      (_, i) => `reducer r${i} on=app.start do= cuont := ${i}`,
    );
    const file = seed(
      `slot count : Int = 0\n${reducers.join("\n")}\ntile App = text(count.show)\n${APP_A}`,
    );
    expect(await readStart(["fix", file])).toMatchObject({
      code: 1,
      stderr: "",
      line: expect.stringMatching(/^error E0103/),
    });
  });

  it.runIf(existsSync("/dev/full"))("still reports a disk with no room", SPAWN, async () => {
    const full = openSync("/dev/full", "w");
    try {
      const child = spawn(process.execPath, [...CLI_ARGV, "spec", "long"], {
        stdio: ["ignore", full, "pipe"],
        env: { ...process.env, KUMIKI_SPEC_DIR: specDir() },
      });
      const [[code], stderr] = await Promise.all([once(child, "close"), text(child.stderr!)]);
      expect({ code, stderr }).toEqual({
        code: 1,
        stderr: expect.stringMatching(/^could not write the output: ENOSPC\b.*\n$/),
      });
    } finally {
      closeSync(full);
    }
  });
});
