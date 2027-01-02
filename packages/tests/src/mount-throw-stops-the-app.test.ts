import { regression } from "@kumikijs/examples";
import { mount } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { freshRoot, mountApp, tick, waitUntil } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { loadApp } from "./helpers/load.ts";
import { thrownBy } from "./helpers/thrown.ts";

describe("a mount the host's logger threw on once the app had started", () => {
  it("leaves the app's timer stopped and its target empty, and mounting it again starts it over", async () => {
    const app = await loadApp(regression("mount-throw-stops-the-app"));
    const root = freshRoot();
    onTestFinished(() => root.remove());
    const logger = throwingLogger("recordReducer", (name) => name === "seeBoard");
    const thrown = thrownBy(() => mount(app, root, { episodeLogger: logger }));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SINK_DOWN);
    expect(root.childNodes.length).toBe(0);
    // Twice the timer's interval: a timer the throw had left running would have fired by now.
    await tick(200);
    expect(app.live?.ticks).toBe(0);

    const { root: again, handle } = mountApp(app);
    onTestFinished(() => {
      handle.dispose();
      again.remove();
    });
    await waitUntil(() => app.live?.ticks === 1);
    expect(again.textContent).toContain("ticks=1");
  });
});
