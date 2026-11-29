import type { EffectResult, EpisodeLogger } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, mountFeature, settled, shown } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";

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
  let thrown = false;
  const once = (): boolean => {
    if (thrown) return false;
    thrown = true;
    return true;
  };
  const base = throwingLogger("recordEffectEnd", once, {
    before: where === "before the built-in logger records it",
    onEpisode: (ep) => handed.push(ep.id),
  });
  const logger: EpisodeLogger = {
    ...base,
    beginTrigger(trigger) {
      const id = base.beginTrigger(trigger);
      opened.push(id);
      return id;
    },
  };
  return { logger, opened, handed };
}

const WHERE: Where[] = [
  "before the built-in logger records it",
  "after the built-in logger records it",
];

// The write's result, which no reducer gets: `done` would append "a", and `failed` "!".
const RESULTS: [string, EffectResult][] = [
  ["ok", { kind: "ok", value: null }],
  ["err", { kind: "err", value: "disk full" }],
];

describe("a request whose effect-end the host's logger threw on (example 308)", () => {
  it.each(
    WHERE.flatMap((where) => RESULTS.map(([name, result]) => [where, name, result] as const)),
  )("with the throw %s and an %s result, is told to app.error once, and every episode is handed over in order", async (where, _, result) => {
    const { logger, opened, handed } = endThrowingOnce(where);
    const { root, errors } = await mountFeature("308-effect-end-throw-commits-episode", {
      episodeLogger: logger,
      providers: { "log.write": () => result },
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

  // A click episode left open would take the steps of the triggers after it.
  it.each(
    WHERE,
  )("with the throw %s, leaves no episode open, so the next click opens its own", async (where) => {
    const { logger, opened, handed } = endThrowingOnce(where);
    const { root } = await mountFeature("308-effect-end-throw-commits-episode", {
      episodeLogger: logger,
      providers: { "log.write": () => ({ kind: "ok", value: null }) },
    });
    click(root, "Send a");
    await settled();
    expect(logger.hasOpenEpisode()).toBe(false);
    const before = opened.length;
    click(root, "More");
    await settled();
    expect(shown(root, "clicks")).toBe("clicks=1");
    expect(opened).toHaveLength(before + 1);
    expect(handed).toEqual(opened);
  });
});
