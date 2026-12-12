import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import type { TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { writeSource } from "./helpers/load.ts";

const EXAMPLE = feature("398-replay-empty-log");
const FIXTURE = EXAMPLE.replace(/\.kumiki$/, ".fixture.jsonl");

async function replayEmptyLog(path: string): Promise<Omit<TestResult, "ms">> {
  const { ms: _ms, ...result } = defined(
    (await testFile(path)).find((r) => r.name === "replay-empty-log"),
    `replay-empty-log's result for ${path}`,
  );
  return result;
}

describe("an episode-test over a log that holds no episodes", () => {
  it("passes as written, where the log holds the episode the slots came from", async () => {
    expect(await replayEmptyLog(EXAMPLE)).toEqual({ name: "replay-empty-log", pass: true });
  });

  it.each([
    ["an empty file", ""],
    ["a file of only blank lines", "\n  \n\n"],
    ["an empty JSON array", "[]\n"],
  ])("fails once the fixture is %s, saying the log held nothing", async (label, log) => {
    const path = writeSource(
      `replay-empty-log/${label.replaceAll(" ", "-")}/398-replay-empty-log`,
      readFileSync(EXAMPLE, "utf8"),
    );
    writeFileSync(join(dirname(path), basename(FIXTURE)), log);
    expect(await replayEmptyLog(path)).toEqual({
      name: "replay-empty-log",
      pass: false,
      expected: "at least one episode in the log",
      actual: "the log holds no episodes, so nothing was replayed",
      diffAt: "load",
    });
  });
});
