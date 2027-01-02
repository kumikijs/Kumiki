import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { click, mountExample, settled, shown } from "./helpers/dom.ts";
import { firstTime, SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { reports } from "./helpers/reports.ts";

const EXAMPLE = regression("debounce-start-throw-resend");

/**
 * Mount the example under a logger that throws once it has recorded the first request's
 * `effect-start`, with every write succeeding.
 */
const mounted = () =>
  mountExample(EXAMPLE, {
    episodeLogger: throwingLogger("recordEffectStart", firstTime()),
    providers: { "log.write": () => ({ kind: "ok", value: null }) },
  });

// Past the 50ms the debounce waits, and long enough for a write and its `.ok` to have arrived.
const PAST_THE_WAIT = 100;

describe("a debounce request that threw as its effect-start was recorded", () => {
  it("leaves the app.error reducer's emit pending, whose write arrives, told to app.error once", async () => {
    const { root, errors } = await mounted();
    click(root, "Send a");
    await settled(PAST_THE_WAIT);
    expect(shown(root, "log")).toBe("log=b");
    expect(shown(root, "crash")).toBe('app.error x1: effect in effect "record"');
    expect(reports(errors)).toEqual([
      expect.stringContaining(`[kumiki] error in effect "record": ${SINK_DOWN}`),
    ]);
  });

  it("has a click within the wait replace that emit, so only the click's write arrives", async () => {
    const { root } = await mounted();
    click(root, "Send a");
    click(root, "Send a");
    await settled(PAST_THE_WAIT);
    expect(shown(root, "log")).toBe("log=a");
    expect(shown(root, "crash")).toBe('app.error x1: effect in effect "record"');
  });
});
