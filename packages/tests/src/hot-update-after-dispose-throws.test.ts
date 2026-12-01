import { feature } from "@kumikijs/examples";
import { createEpisodeLogger, type Episode, mount } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { hotSwap, type Running } from "../../cli/src/dev/hot-swap.ts";
import { button, click, freshRoot } from "./helpers/dom.ts";
import { SINK_DOWN } from "./helpers/episodes.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = feature("323-hot-update-after-dispose-throws");

describe("a hot update while disposing the running app throws", () => {
  it("mounts the new code and shows what disposing threw", async () => {
    const root = freshRoot();
    const committed: Episode[] = [];
    // As a host's log that refuses an episode a cancel commits.
    const logger = createEpisodeLogger({
      onCommit: (ep) => {
        committed.push(ep);
        if (ep.steps.some((s) => s.kind === "effect-cancel")) throw new Error(SINK_DOWN);
      },
    });
    const running: Running = { app: await loadApp(EXAMPLE), handle: null };
    running.handle = mount(running.app, root, { episodeLogger: logger });
    click(root, "Write");
    const next = await loadApp(EXAMPLE);
    const shown: string[] = [];

    hotSwap(running, next, {
      mount: (app) => mount(app, root, { episodeLogger: logger }),
      onRemount: () => {},
      showError: (message) => shown.push(message),
    });

    expect(committed.at(-1)?.steps.at(-1)).toMatchObject({
      kind: "effect-cancel",
      targetId: "save",
    });
    expect(shown).toEqual([`disposing the old app threw: ${SINK_DOWN}`]);
    expect(running.app).toBe(next);
    expect(button(root, "Write")).toBeTruthy();
  });
});
