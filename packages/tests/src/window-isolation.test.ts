import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";

const VITEST = join(
  dirname(createRequire(import.meta.url).resolve("vitest/package.json")),
  "vitest.mjs",
);
const CONFIG = join(import.meta.dirname, "fixtures", "window-isolation", "vitest.config.ts");

// Two files that run in turn on one worker: the second checks it meets nothing the first left.
it("gives each file a worker runs in turn a window, timers and modules of its own", {
  timeout: 60_000,
}, () => {
  const run = spawnSync(process.execPath, [VITEST, "run", "--config", CONFIG], {
    encoding: "utf8",
    // Uncoloured even under a runner that forces colour, so the summary reads as plain text.
    env: { ...process.env, NO_COLOR: "1" },
  });
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
  expect(run.stdout).toMatch(/Tests {2}2 passed \(2\)/);
});
