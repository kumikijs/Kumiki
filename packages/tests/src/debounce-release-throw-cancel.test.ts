import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { click, mountExample, settled, shown } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { reports } from "./helpers/reports.ts";

const EXAMPLE = regression("debounce-release-throw-cancel");

/**
 * Mount the example under the built-in logger, which throws each time it has recorded a request
 * released before it launched, with every write succeeding.
 */
const mounted = () =>
  mountExample(EXAMPLE, {
    episodeLogger: throwingLogger("cancelPendingEffect", () => true),
    providers: { "log.write": () => ({ kind: "ok", value: null }) },
  });

// Past the 50ms the debounce waits, and long enough for a write and its `.ok` to have arrived.
const PAST_THE_WAIT = 100;

describe("a debounce emit whose release of the request it replaced threw", () => {
  it("is cleared by the cancel the app.error reducer emits, so no write arrives", async () => {
    const { root, errors } = await mounted();
    click(root, "Send a");
    click(root, "Send a");
    await settled(PAST_THE_WAIT);
    expect(shown(root, "log")).toBe("log=");
    expect(shown(root, "crash")).toBe("app.error x1");
    expect(reports(errors)).toEqual([
      expect.stringContaining(`[kumiki] error in effect "record": ${SINK_DOWN}`),
    ]);
  });

  it("leaves a later click's write to arrive", async () => {
    const { root } = await mounted();
    click(root, "Send a");
    click(root, "Send a");
    await settled(PAST_THE_WAIT);
    click(root, "Send a");
    await settled(PAST_THE_WAIT);
    expect(shown(root, "log")).toBe("log=a");
    expect(shown(root, "crash")).toBe("app.error x1");
  });
});
