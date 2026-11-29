import { readdirSync } from "node:fs";
import { join } from "node:path";
import { app } from "@kumikijs/examples";
import { expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

it(
  "leaves the code a run compiled in Node's compile cache, for the next run to read",
  SPAWN,
  () => {
    const tmp = tempDir();
    // Every variable os.tmpdir() reads, so the default cache lands in `tmp` on any platform; an
    // empty NODE_COMPILE_CACHE leaves the choice to the CLI instead of turning the cache on itself.
    const env = { TMPDIR: tmp, TEMP: tmp, TMP: tmp, NODE_COMPILE_CACHE: "" };
    const { code, out } = runCli(["check", app("01-counter")], { env });
    expect(code, out).toBe(0);
    expect(readdirSync(join(tmp, "node-compile-cache"))).not.toEqual([]);
  },
);
