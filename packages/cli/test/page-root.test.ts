import { describe, expect, it } from "vitest";
import { ensureDom } from "../src/load.ts";
import { runScenarioSource, smokeSource } from "../src/smoke.ts";

/** Shows the path the history router reads from the page it is mounted on. */
const WHERE = `
tile Home     = page(heading("home at " + route.path))
tile NotFound = page(heading("lost at " + route.path))
app Where
    caps   = []
    routes = {"/" -> Home, "/404" -> NotFound}
    init   = []
`;

/** Where a run before may have left the page: another path, or another origin. */
const LEFT_AT = ["http://localhost/elsewhere", "https://example.com/away"];

describe("a smoke or scenario run starts on the page root, wherever a run before left it", () => {
  it.each(LEFT_AT)("a scenario run after one that left the page at %s", async (href) => {
    await ensureDom();
    location.href = href;
    const report = await runScenarioSource(WHERE, {
      steps: [{ label: "mounts at /", expect: { domIncludes: ["home at /"] } }],
    });
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(location.href).toBe("http://localhost/");
  }, 30_000);

  it.each(LEFT_AT)("a smoke run after one that left the page at %s", async (href) => {
    await ensureDom();
    location.href = href;
    const report = await smokeSource(WHERE);
    expect(report.issues).toEqual([]);
    expect(location.href).toBe("http://localhost/");
  }, 30_000);
});
