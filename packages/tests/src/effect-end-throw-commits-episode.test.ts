import { createEpisodeLogger, type EpisodeLogger } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, mountFeature, tick } from "./helpers/dom.ts";

const SINK_DOWN = "episode sink offline";

/** Where a host's logger throws, once, as it records a request's `effect-end`. */
type Where = "before the built-in logger records it" | "after the built-in logger records it";

/**
 * The built-in logger with an `onEpisode` hook, wrapped by a host's logger that throws once, as
 * `where` says, as it records a request's `effect-end`. Also the ids of the episodes it opened
 * and of those it handed over, oldest first.
 */
function endThrowingOnce(where: Where): {
  logger: EpisodeLogger;
  opened: string[];
  handed: string[];
} {
  const opened: string[] = [];
  const handed: string[] = [];
  const base = createEpisodeLogger({ onEpisode: (ep) => handed.push(ep.id) });
  let thrown = false;
  const throwOnce = (): void => {
    if (thrown) return;
    thrown = true;
    throw new Error(SINK_DOWN);
  };
  const logger: EpisodeLogger = {
    ...base,
    beginTrigger(trigger) {
      const id = base.beginTrigger(trigger);
      opened.push(id);
      return id;
    },
    recordEffectEnd(token, name, result, value) {
      if (where === "before the built-in logger records it") throwOnce();
      const exit = base.recordEffectEnd(token, name, result, value);
      throwOnce();
      return exit;
    },
  };
  return { logger, opened, handed };
}

// Long enough for a write and its `.ok` to have arrived.
const settled = (): Promise<void> => tick(30);

/** The text of the element `id` names in `root`. */
const shown = (root: ParentNode, id: string): string | null | undefined =>
  root.querySelector(`#${id}`)?.textContent;

describe("a request whose effect-end the host's logger threw on (example 308)", () => {
  it.each<Where>([
    "before the built-in logger records it",
    "after the built-in logger records it",
  ])("with the throw %s, is told to app.error once, and every episode is handed over in order", async (where) => {
    const { logger, opened, handed } = endThrowingOnce(where);
    const { root, errors } = await mountFeature("308-effect-end-throw-commits-episode", {
      episodeLogger: logger,
      providers: { "log.write": () => ({ kind: "ok", value: null }) },
    });
    click(root, "Send a");
    await settled();
    click(root, "More");
    await settled();
    expect(shown(root, "log")).toBe("log=");
    expect(shown(root, "clicks")).toBe("clicks=1");
    expect(shown(root, "crash")).toBe('app.error x1: effect in effect "record"');
    expect(handed).toEqual(opened);
    expect(errors.filter((line) => line.startsWith("[kumiki]"))).toEqual([
      expect.stringContaining(`[kumiki] error in effect "record": ${SINK_DOWN}`),
    ]);
  });
});
