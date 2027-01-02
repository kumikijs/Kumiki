import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { click, mountExample, settled, shown } from "./helpers/dom.ts";
import { firstTime, SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { reports } from "./helpers/reports.ts";

/** A logger that throws in place of recording the first request's `effect-start`. */
const startThrowingOnce = () => throwingLogger("recordEffectStart", firstTime(), { before: true });

describe("a once input whose first request threw as its effect-start was recorded", () => {
  it("is told to app.error once, reaches the console once, and the next click's write arrives", async () => {
    const { root, errors } = await mountExample(regression("once-start-throw-not-spent"), {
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
    expect(reports(errors)).toEqual([
      expect.stringContaining(`[kumiki] error in effect "record": ${SINK_DOWN}`),
    ]);
  });

  it("is spent by the write that arrived, so a third click's emit is discarded", async () => {
    const { root } = await mountExample(regression("once-start-throw-not-spent"), {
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
