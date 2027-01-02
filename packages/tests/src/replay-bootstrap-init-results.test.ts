import { readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { parseEpisodeLogText } from "@kumikijs/compiler/node";
import { regression } from "@kumikijs/examples";
import type { CapabilityProvider, EpisodeLogEntry, RequestTarget } from "@kumikijs/runtime";
import { requestUrl } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { recordedRender, untimed } from "./helpers/episodes.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = regression("replay-bootstrap-init-results");
const FIXTURE = EXAMPLE.replace(/\.kumiki$/, ".fixture.jsonl");

const [recorded] = parseEpisodeLogText(readFileSync(FIXTURE, "utf8")) as EpisodeLogEntry[];

/** Answers what the example's `.http.json` answers. */
const answers: CapabilityProvider = async (request) => {
  const text = { "/quote/today": "Stay curious", "/user/me": "Yui" }[
    requestUrl(request as RequestTarget)
  ];
  return text === undefined
    ? { kind: "err", value: { status: 404, message: "HTTP 404", body: { _tag: "None" } } }
    : { kind: "ok", value: text };
};

describe("an `ssr.hydrate` bootstrap whose `app.init` results reached three reducers", () => {
  it("has a fixture the SSR pass records", async () => {
    const { rendered, recorded: fresh } = await recordedRender(await loadApp(EXAMPLE), {
      providers: { "http.get": answers },
    });
    expect(rendered.snapshot.slots).toEqual({
      quote: "Stay curious (today)",
      quoted: true,
      user: "Yui",
    });
    expect(untimed(fresh)).toEqual(untimed(defined(recorded, "the fixture's bootstrap")));
  });

  it("passes its episode-test, which replays every reducer on the result and input it took", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map(({ ms: _ms, ...result }) => result)).toEqual([
      { name: "replay-bootstrap", pass: true },
    ]);
  });
});
