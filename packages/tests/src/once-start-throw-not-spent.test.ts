import { createEpisodeLogger, type EpisodeLogger } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, mountFeature, tick } from "./helpers/dom.ts";

const SINK_DOWN = "episode sink offline";

/** The built-in logger, which throws as it records the first request's `effect-start`. */
function startThrowingOnce(): EpisodeLogger {
  const base = createEpisodeLogger();
  let thrown = false;
  return {
    ...base,
    recordEffectStart(name, args) {
      if (thrown) return base.recordEffectStart(name, args);
      thrown = true;
      throw new Error(SINK_DOWN);
    },
  };
}

// Long enough for a write and its `.ok` to have arrived.
const settled = (): Promise<void> => tick(30);

/** The text of the element `id` names in `root`. */
const shown = (root: ParentNode, id: string): string | null | undefined =>
  root.querySelector(`#${id}`)?.textContent;

describe("a once input whose first request threw as its effect-start was recorded (example 307)", () => {
  it("is told to app.error once, reaches the console once, and the next click's write arrives", async () => {
    const { root, errors } = await mountFeature("307-once-start-throw-not-spent", {
      episodeLogger: startThrowingOnce(),
      providers: { "log.write": () => ({ kind: "ok", value: null }) },
    });
    click(root, "Send a");
    await settled();
    expect(shown(root, "log")).toBe("log=");
    expect(shown(root, "crash")).toBe('app.error x1: effect in effect "record"');
    click(root, "Send a");
    await settled();
    expect(shown(root, "log")).toBe("log=a");
    expect(shown(root, "crash")).toBe('app.error x1: effect in effect "record"');
    expect(errors.filter((line) => line.startsWith("[kumiki]"))).toEqual([
      expect.stringContaining(`[kumiki] error in effect "record": ${SINK_DOWN}`),
    ]);
  });

  it("is spent by the write that arrived, so a third click's emit is discarded", async () => {
    const { root } = await mountFeature("307-once-start-throw-not-spent", {
      episodeLogger: startThrowingOnce(),
      providers: { "log.write": () => ({ kind: "ok", value: null }) },
    });
    for (let i = 0; i < 3; i++) {
      click(root, "Send a");
      await settled();
    }
    expect(shown(root, "log")).toBe("log=a");
  });
});
