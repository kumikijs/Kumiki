import type { EpisodeLogger } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, mountFeature, tick } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";

const EXAMPLE = "310-debounce-start-throw-resend";

/** The built-in logger, which throws once it has recorded the first request's `effect-start`. */
function startThrowingOnce(): EpisodeLogger {
  let thrown = false;
  return throwingLogger("recordEffectStart", () => {
    if (thrown) return false;
    thrown = true;
    return true;
  });
}

/** Mount example 310 under {@link startThrowingOnce}, with every write succeeding. */
const mounted = () =>
  mountFeature(EXAMPLE, {
    episodeLogger: startThrowingOnce(),
    providers: { "log.write": () => ({ kind: "ok", value: null }) },
  });

// Past the 50ms the debounce waits, and long enough for a write and its `.ok` to have arrived.
const settled = (): Promise<void> => tick(100);

/** The text of the element `id` names in `root`. */
const shown = (root: ParentNode, id: string): string | null | undefined =>
  root.querySelector(`#${id}`)?.textContent;

describe("a debounce request that threw as its effect-start was recorded (example 310)", () => {
  it("leaves the app.error reducer's emit pending, whose write arrives, told to app.error once", async () => {
    const { root, errors } = await mounted();
    click(root, "Send a");
    await settled();
    expect(shown(root, "log")).toBe("log=b");
    expect(shown(root, "crash")).toBe('app.error x1: effect in effect "record"');
    expect(errors.filter((line) => line.startsWith("[kumiki]"))).toEqual([
      expect.stringContaining(`[kumiki] error in effect "record": ${SINK_DOWN}`),
    ]);
  });

  it("has a click within the wait replace that emit, so only the click's write arrives", async () => {
    const { root } = await mounted();
    click(root, "Send a");
    click(root, "Send a");
    await settled();
    expect(shown(root, "log")).toBe("log=a");
    expect(shown(root, "crash")).toBe('app.error x1: effect in effect "record"');
  });
});
