import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import type { CapabilityProvider } from "@kumikijs/runtime";
import { renderToString } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = regression("status-handler-own-err-once");

/** Fails every request with a 503, as the example's `.http.json` does. */
const busy: CapabilityProvider = async () => ({
  kind: "err",
  value: { status: 503, message: "HTTP 503", body: { _tag: "None" } },
});

describe("a reducer that is the failing effect's `.err` reducer and the one `on-5xx` names", () => {
  it("runs once for the server pass's failed init request", async () => {
    const rendered = await renderToString(await loadApp(EXAMPLE), {
      providers: { "http.get": busy },
    });
    expect(rendered.snapshot.slots).toEqual({ n: 1 });
    const reducers = rendered.bootstrapEpisode.steps.filter((s) => s.kind === "reducer");
    expect(reducers.map((s) => s.name)).toEqual(["refreshFailed"]);
  });

  it("runs once in the example's reducer-test", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.actual])).toEqual([
      ["a-503-counts-once", true, ""],
    ]);
  });
});
