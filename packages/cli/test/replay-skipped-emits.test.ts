import { readFileSync } from "node:fs";
import { join } from "node:path";
import { feature } from "@kumikijs/examples";
import { expect, it } from "vitest";
import { runCli, spawns } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

it("replays the emits that a shared request answered as the run recorded them", spawns(2), () => {
  const program = feature("107-shared-request");
  const logFile = join(tempDir(), "run.log.jsonl");
  const scenario = program.replace(/\.kumiki$/, ".scenario.json");
  const ran = runCli(["run", program, scenario, "--episode-log", logFile]);
  expect(ran.code, ran.out).toBe(0);
  const skipped = readFileSync(logFile, "utf8").match(/"kind":"effect-skip".*?"reason":"\w+"/g);
  expect(skipped).toEqual([
    '"kind":"effect-skip","name":"load-user","args":1,"reason":"running"',
    '"kind":"effect-skip","name":"load-user","args":1,"reason":"fresh"',
  ]);

  const mocks = ["--mock", "load-user: from-log", "--mock", "rename-user: from-log"];
  const replayed = runCli(["replay", program, "--from-log", logFile, ...mocks]);
  expect(replayed.code, replayed.out).toBe(0);
  const told = replayed.stdout
    .split("\n")
    .filter((line) => /effect-(start|skip)\] load/.test(line));
  expect(told.map((line) => line.trim())).toEqual([
    "[effect-start] load-user([1])",
    "[effect-skip] load-user([1])  (running)",
    "[effect-start] load-user([1])",
  ]);
  expect(replayed.stdout).toContain('final slots: {"users":{"1":{"id":1,"name":"Ada Lovelace"}}');
});
