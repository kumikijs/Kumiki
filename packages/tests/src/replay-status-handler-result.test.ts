import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { parseEpisodeLogText } from "@kumikijs/compiler/node";
import { regression } from "@kumikijs/examples";
import type { EpisodeLogEntry } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { recordedRender, untimed } from "./helpers/episodes.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = regression("replay-status-handler-result");
const FIXTURE = EXAMPLE.replace(/\.kumiki$/, ".fixture.jsonl");

const [recorded] = parseEpisodeLogText(readFileSync(FIXTURE, "utf8")) as EpisodeLogEntry[];

describe("an `ssr.hydrate` bootstrap a reducer `app.http` names for a status opens", () => {
  it("has a fixture the SSR pass records when the init request answers 401", async () => {
    const { recorded: fresh } = await recordedRender(await loadApp(EXAMPLE), {
      providers: {
        "http.get": async () => ({
          kind: "err" as const,
          value: { status: 401, message: "HTTP 401", body: { _tag: "None" } },
        }),
      },
    });
    expect(untimed(fresh)).toEqual(untimed(defined(recorded, "the fixture's bootstrap")));
  });

  it("passes its episode-test, which replays the reducer on the 401 it took", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map(({ ms: _ms, ...result }) => result)).toEqual([
      { name: "replay-status-handler", pass: true },
    ]);
  });
});
