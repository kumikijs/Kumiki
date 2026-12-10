import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { parseEpisodeLogText } from "@kumikijs/compiler/node";
import { feature } from "@kumikijs/examples";
import type { EpisodeLogEntry } from "@kumikijs/runtime";
import { renderToString } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = feature("401-replay-status-handler-result");
const FIXTURE = EXAMPLE.replace(/\.kumiki$/, ".fixture.jsonl");

const [recorded] = parseEpisodeLogText(readFileSync(FIXTURE, "utf8")) as EpisodeLogEntry[];

/** An episode as the log keeps it, less its id and the times each line was written. */
function untimed(ep: EpisodeLogEntry): unknown {
  const { ts: _ts, ...trigger } = ep.trigger;
  return {
    trigger,
    status: ep.status,
    steps: ep.steps.map(({ ts: _stepTs, ...step }) => step),
  };
}

describe("an `ssr.hydrate` bootstrap a reducer `app.http` names for a status opens", () => {
  it("has a fixture the SSR pass records when the init request answers 401", async () => {
    const rendered = await renderToString(await loadApp(EXAMPLE), {
      providers: {
        "http.get": async () => ({
          kind: "err" as const,
          value: { status: 401, message: "HTTP 401", body: { _tag: "None" } },
        }),
      },
    });
    // Through JSON, because that is how an episode reaches the log.
    const fresh = JSON.parse(JSON.stringify(rendered.bootstrapEpisode)) as EpisodeLogEntry;
    expect(untimed(fresh)).toEqual(untimed(defined(recorded, "the fixture's bootstrap")));
  });

  it("passes its episode-test, which replays the reducer on the 401 it took", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map(({ ms: _ms, ...result }) => result)).toEqual([
      { name: "replay-status-handler", pass: true },
    ]);
  });
});
