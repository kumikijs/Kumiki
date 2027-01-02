import { readFileSync } from "node:fs";
import { regression } from "@kumikijs/examples";
import type { Scenario } from "@kumikijs/runtime";
import { createEpisodeLogger, runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { withRoot } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";

// Its scenario cancels the search's handle after the response has arrived.
const EXAMPLE = regression("effect-id-opaque");
const SCENARIO = JSON.parse(
  readFileSync(EXAMPLE.replace(/\.kumiki$/, ".scenario.json"), "utf8"),
) as Scenario;

describe("an http.cancel of a request that has completed, in compiled code", () => {
  it("is recorded as releasing nothing, with the id it named", async () => {
    const app = await loadApp(EXAMPLE);
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const report = await withRoot((root) =>
      runScenario(app, root, SCENARIO, { episodeLogger: logger }),
    );
    expect(report.ok, failureDetail(report)).toBe(true);
    const steps = logger.list().flatMap((ep) => ep.steps);
    const kept = steps.flatMap((s) => (s.kind === "reducer" ? s["slot-diffs"] : []));
    const handle = kept.find((d) => d.name === "lastSearch")?.after;
    expect(handle).toEqual(expect.stringMatching(/./));
    expect(steps.filter((s) => s.kind === "effect-cancel")).toEqual([
      { kind: "effect-cancel", targetId: handle, released: false, ts: expect.any(Number) },
    ]);
  });
});
