import { regression } from "@kumikijs/examples";
import type { MountedApp } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { find, mountExample } from "./helpers/dom.ts";
import { firstTime, SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { thrownBy } from "./helpers/thrown.ts";

describe("a click the host's logger threw on as it opened the click's episode", () => {
  it("still runs the click's reducer and hands the throw to the click, and the next click's episode commits", async () => {
    const logger = throwingLogger(
      "beginTrigger",
      firstTime((t) => t.kind === "ui.click"),
    );
    const { app, root } = await mountExample(regression("episode-open-throw-runs-the-reducer"), {
      episodeLogger: logger,
    });
    // Straight to the seam a click reaches, so the throw comes back here.
    const bump = (): void => {
      (app as MountedApp)._dispatch("bump", {});
    };
    const thrown = thrownBy(bump);
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SINK_DOWN);
    expect(find(root, "#count").textContent).toBe("count=1");
    expect(thrownBy(bump)).toBeUndefined();
    expect(find(root, "#count").textContent).toBe("count=2");
    // The episode the logger opened before it threw closed with the click, so the second click
    // opened its own, and both committed.
    expect(logger.hasOpenEpisode()).toBe(false);
    expect(logger.list().filter((ep) => ep.trigger.kind === "ui.click")).toHaveLength(2);
  });
});
