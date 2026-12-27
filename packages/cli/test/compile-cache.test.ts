import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { nodeRuntimeBundlePath } from "@kumikijs/compiler/node";
import { app } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { type ChildEnv, runCli, spawns } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

const SRC = join(import.meta.dirname, "..", "src");

/**
 * Where the CLI's own call puts the cache: under `tmp`, by every variable `os.tmpdir()` reads.
 * `NODE_COMPILE_CACHE` set to a directory would turn the cache on as Node starts, before the CLI's
 * call; `NODE_DISABLE_COMPILE_CACHE` set at all would turn it off.
 */
function cacheEnv(tmp: string): ChildEnv {
  return {
    TMPDIR: tmp,
    TEMP: tmp,
    TMP: tmp,
    NODE_COMPILE_CACHE: "",
    NODE_DISABLE_COMPILE_CACHE: undefined,
  };
}

/** The modules a run read back from the cache, by URL, from Node's own report of it. */
function readBack(args: readonly string[], env: ChildEnv): string[] {
  const run = runCli(args, { env: { ...env, NODE_DEBUG_NATIVE: "COMPILE_CACHE" } });
  expect(run.code, run.out).toBe(0);
  return [...run.stderr.matchAll(/V8 code cache for ESM (\S+) was accepted/g)].map(
    (m) => m[1] ?? "",
  );
}

describe("Node's compile cache", () => {
  it(
    "is on before the program loads, so the next run reads the program and its verb back",
    spawns(2),
    () => {
      const env = cacheEnv(tempDir());
      const args = ["check", app("01-counter")];
      expect(runCli(args, { env }).code).toBe(0);
      expect(readBack(args, env)).toEqual(
        expect.arrayContaining([
          pathToFileURL(join(SRC, "program.ts")).href,
          pathToFileURL(join(SRC, "commands", "check.ts")).href,
        ]),
      );
    },
  );

  it(
    "reads the runtime a loaded app imports back on the next run, rather than adding it again",
    spawns(2),
    () => {
      const env = cacheEnv(tempDir());
      const args = ["smoke", app("01-counter")];
      expect(runCli(args, { env }).code).toBe(0);
      const runtime = pathToFileURL(nodeRuntimeBundlePath()).href;
      expect(readBack(args, env).filter((url) => url.startsWith(`${runtime}?`))).not.toEqual([]);
    },
  );
});
