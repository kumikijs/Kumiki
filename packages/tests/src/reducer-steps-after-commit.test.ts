import { readFileSync } from "node:fs";
import { regression } from "@kumikijs/examples";
import { type MountedApp, runScenario, type Scenario } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { mountExample, tick, waitUntil, withRoot } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { loadApp } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";

type Saved = {
  text: string;
  thrown: unknown;
  /** `beats` right after the save, and again once `autosave` would have fired a few more times. */
  beats: [unknown, unknown];
};

/**
 * Mount `reducer-steps-after-commit` under a logger that throws while it records `save`, let `autosave` fire,
 * click Save and wait for both effects' results.
 */
async function saveOnce(): Promise<Saved> {
  const { app, root } = await mountExample(regression("reducer-steps-after-commit"), {
    episodeLogger: throwingLogger("recordReducer", (name) => name === "save"),
  });
  await waitUntil(() => (app.live?.beats as number) > 0);
  let thrown: unknown;
  try {
    // Straight to the seam a click reaches, so the throw comes back here.
    (app as MountedApp)._dispatch("save", {});
  } catch (e) {
    thrown = e;
  }
  await waitUntil(() => root.textContent?.includes("stored=1 stamps=1") ?? false);
  const after = app.live?.beats;
  await tick(150);
  return { text: root.textContent ?? "", thrown, beats: [after, app.live?.beats] };
}

describe("a throw while the episode logger records a committed save (`reducer-steps-after-commit`)", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("still runs both of the save's effects", async () => {
    const { text } = await saveOnce();
    expect(text).toContain("stored=1 stamps=1");
  });

  it("still stops autosave", async () => {
    const { beats } = await saveOnce();
    expect(beats[1]).toBe(beats[0]);
  });

  it("hands the throw on to the click that ran the save", async () => {
    const { thrown } = await saveOnce();
    expect((thrown as Error).message).toBe(SINK_DOWN);
  });
});

describe("`reducer-steps-after-commit`'s scenario", () => {
  afterEach(() => {
    localStorage.clear();
  });

  // On a loaded machine the first autosave beat can come before the click. Settling 60ms after the
  // mount, longer than the 50ms interval, makes that order certain.
  it("passes when its click comes after autosave has fired", async () => {
    const file = regression("reducer-steps-after-commit");
    const app = await loadApp(file);
    const scenario = JSON.parse(
      readFileSync(file.replace(/\.kumiki$/, ".scenario.json"), "utf8"),
    ) as Scenario;
    const report = await withRoot((root) => runScenario(app, root, scenario, { settleMs: 60 }));
    // By label: a mount that reports errors puts a "mount" step first.
    const beforeClick = report.steps.find((s) => s.label === "nothing is saved at mount");
    expect(beforeClick?.state?.beats, "the click came before autosave fired").toBeGreaterThan(0);
    expect(report.ok, failureDetail(report)).toBe(true);
  });
});
