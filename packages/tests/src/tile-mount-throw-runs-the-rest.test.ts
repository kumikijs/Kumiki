import { createEpisodeLogger, type EpisodeLogger } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, mountFeature } from "./helpers/dom.ts";

const SINK_DOWN = "episode sink offline";

/** The built-in logger, which throws each time it has recorded the reducer `name`. */
function throwingAfterRecording(name: string): EpisodeLogger {
  const base = createEpisodeLogger();
  return {
    ...base,
    recordReducer(reducer, slotDiffs, emits, envReads) {
      base.recordReducer(reducer, slotDiffs, emits, envReads);
      if (reducer === name) throw new Error(SINK_DOWN);
    },
  };
}

/** What a click hands back: the throw that left it, if one did. */
function thrownBy(run: () => void): unknown {
  try {
    run();
  } catch (e) {
    return e;
  }
  return undefined;
}

/** The text of the element `id` names in `root`. */
const shown = (root: ParentNode, id: string): string | null | undefined =>
  root.querySelector(`#${id}`)?.textContent;

describe("a tile.mount reducer the host's logger threw on (example 309)", () => {
  it("leaves every other tile.mount and tile.unmount reducer of the render to run, then leaves the click", async () => {
    const { root } = await mountFeature("309-tile-mount-throw-runs-the-rest", {
      episodeLogger: throwingAfterRecording("seeFirst"),
    });
    const thrown = thrownBy(() => click(root, "Open"));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SINK_DOWN);
    expect(shown(root, "seen")).toBe("seen=First Second -Closed ");
    expect(root.textContent).toContain("firstsecond");
    // They ran in that render, so the next one owes none of them.
    expect(thrownBy(() => click(root, "Open"))).toBeUndefined();
    expect(shown(root, "seen")).toBe("seen=First Second -Closed ");
  });
});
