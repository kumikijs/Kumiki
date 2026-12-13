import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { testFile } from "@kumikijs/cli";
import { parseEpisodeLogText } from "@kumikijs/compiler/node";
import { feature } from "@kumikijs/examples";
import type { EpisodeLogEntry, TestResult } from "@kumikijs/runtime";
import { renderToString } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { loadApp, writeSource } from "./helpers/load.ts";

const EXAMPLE = feature("400-replay-entry-result-missing");
const FIXTURE = EXAMPLE.replace(/\.kumiki$/, ".fixture.jsonl");

const [recorded] = parseEpisodeLogText(readFileSync(FIXTURE, "utf8")) as EpisodeLogEntry[];
const bootstrap = defined(recorded, "the fixture's bootstrap");

/** An episode as the log keeps it, less its id and the times each line was written. */
function untimed(ep: EpisodeLogEntry): unknown {
  const { ts: _ts, ...trigger } = ep.trigger;
  return {
    trigger,
    status: ep.status,
    steps: ep.steps.map(({ ts: _stepTs, ...step }) => step),
  };
}

async function replayEntryResult(path: string): Promise<Omit<TestResult, "ms">> {
  const { ms: _ms, ...result } = defined(
    (await testFile(path)).find((r) => r.name === "replay-entry-result"),
    `replay-entry-result's result for ${path}`,
  );
  return result;
}

describe("an episode-test over an `ssr.hydrate` bootstrap that lacks its entry reducer's result", () => {
  it("has a fixture the SSR pass records for the program", async () => {
    const rendered = await renderToString(await loadApp(EXAMPLE), {
      providers: { "http.get": async () => ({ kind: "ok" as const, value: { name: "ada" } }) },
    });
    // Through JSON, because that is how an episode reaches the log.
    const fresh = JSON.parse(JSON.stringify(rendered.bootstrapEpisode)) as EpisodeLogEntry;
    expect(untimed(fresh)).toEqual(untimed(bootstrap));
  });

  it("passes as written, where the log carries the result `loaded` ran on", async () => {
    expect(await replayEntryResult(EXAMPLE)).toEqual({ name: "replay-entry-result", pass: true });
  });

  it("fails once the fixture loses its effect steps, naming the episode and the reducer", async () => {
    const path = writeSource(
      "replay-entry-result-missing/400-replay-entry-result-missing",
      readFileSync(EXAMPLE, "utf8"),
    );
    const trimmed: EpisodeLogEntry = {
      ...bootstrap,
      steps: bootstrap.steps.filter((s) => s.kind !== "effect-start" && s.kind !== "effect-end"),
    };
    writeFileSync(join(dirname(path), basename(FIXTURE)), `${JSON.stringify(trimmed)}\n`);
    expect(await replayEntryResult(path)).toEqual({
      name: "replay-entry-result",
      pass: false,
      expected: "a recorded result for every entry reducer",
      actual: `${bootstrap.id}: no recorded result for loaded`,
      diffAt: "episodes",
    });
  });
});
