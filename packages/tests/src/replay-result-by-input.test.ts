import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { type EpisodeLogEntry, replayEpisodes } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { type LiveApp, recordScenario, withFixture } from "./helpers/episodes.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = regression("replay-result-by-input");

/** The input of each `effect-start` `ep` recorded, in order. */
const startedInputs = (ep: EpisodeLogEntry): unknown[] =>
  ep.steps.flatMap((s) => (s.kind === "effect-start" ? [s.args] : []));

/** Replay `episodes` with `loadUser` answered from the log, as `replay-by-input` does. */
async function replay(episodes: EpisodeLogEntry[]) {
  const app = (await loadApp(EXAMPLE)) as LiveApp;
  const answered: string[] = [];
  let asked: unknown;
  const report = replayEpisodes({
    app: {
      live: app.live,
      slots: app.slots,
      reducers: app.reducers,
      effects: app.effects,
      caps: app.caps,
      http: app.http,
    },
    episodes,
    mocks: { loadUser: { policy: "from-log" } },
    observer: (ev) => {
      if (ev.kind === "effect-start") asked = ev.args;
      if (ev.kind === "effect-end") {
        answered.push(`${JSON.stringify(asked)} = ${JSON.stringify(ev.value)}`);
      }
      return "continue";
    },
  });
  return { answered, report };
}

describe("a `from-log` mock over an emit `once` dropped ahead of one it launched", () => {
  it("is recorded with an `effect-start` for the input `once` launched alone", async () => {
    const log = await recordScenario(EXAMPLE);
    expect(log.map(startedInputs)).toEqual([["a"], ["b"]]);
  });

  it("answers each replayed emit with the result recorded for its input", async () => {
    const { answered, report } = await replay(await recordScenario(EXAMPLE));
    expect(answered).toEqual(['["a"] = {"name":"Ann"}', '["b"] = {"name":"Bob"}']);
    expect(report.fromLogResultsMissing).toEqual([]);
    expect(report.finalSlots).toEqual({ names: "a=Ann;b=Bob;" });
  });

  it.each([
    [
      "the log the scenario records",
      async () => withFixture(EXAMPLE, await recordScenario(EXAMPLE)),
    ],
    ["the example's committed fixture", async () => EXAMPLE],
  ])("passes `replay-by-input` over %s", async (_, source) => {
    const path = await source();
    const { ms: _ms, ...result } = defined(
      (await testFile(path)).find((r) => r.name === "replay-by-input"),
      `replay-by-input's result for ${path}`,
    );
    expect(result).toEqual({ name: "replay-by-input", pass: true });
  });
});
