import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { parseEpisodeLogText } from "@kumikijs/compiler/node";
import { feature } from "@kumikijs/examples";
import type { CapabilityProvider, EpisodeLogEntry } from "@kumikijs/runtime";
import { renderToString } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { untimed } from "./helpers/episodes.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = feature("430-replay-bootstrap-init-results");
const FIXTURE = EXAMPLE.replace(/\.kumiki$/, ".fixture.jsonl");

const [recorded] = parseEpisodeLogText(readFileSync(FIXTURE, "utf8")) as EpisodeLogEntry[];

/** Answers what the example's `.http.json` answers. */
const answers: CapabilityProvider = async (request) => {
  const { url } = request as { url: string };
  const text = { "/quote/today": "Stay curious", "/user/me": "Yui" }[url];
  return text === undefined
    ? { kind: "err", value: { status: 404, message: "HTTP 404", body: { _tag: "None" } } }
    : { kind: "ok", value: text };
};

describe("an `ssr.hydrate` bootstrap whose `app.init` results reached three reducers", () => {
  it("has a fixture the SSR pass records", async () => {
    const rendered = await renderToString(await loadApp(EXAMPLE), {
      providers: { "http.get": answers },
    });
    expect(rendered.snapshot.slots).toEqual({
      quote: "Stay curious (today)",
      quoted: true,
      user: "Yui",
    });
    // Through JSON, because that is how an episode reaches the log.
    const fresh = JSON.parse(JSON.stringify(rendered.bootstrapEpisode)) as EpisodeLogEntry;
    expect(untimed(fresh)).toEqual(untimed(defined(recorded, "the fixture's bootstrap")));
  });

  it("passes its episode-test, which replays every reducer on the result and input it took", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map(({ ms: _ms, ...result }) => result)).toEqual([
      { name: "replay-bootstrap", pass: true },
    ]);
  });
});
