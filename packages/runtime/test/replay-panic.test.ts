import type { EpisodeLogEntry, ReplayEvent } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { replayableApp, replayInto } from "./helpers/episode-apps.ts";

describe("replayEpisodes panic emit", () => {
  const panicEpisode: EpisodeLogEntry = {
    id: "ep_panic",
    trigger: { kind: "ui.click", target: "BoomBtn", ts: 1 },
    steps: [{ kind: "reducer", name: "boom", "slot-diffs": [], emits: [], ts: 2 }],
    status: "panic",
  };

  it("emits a panic event enriched with stack, cause chain, category, and location", () => {
    const app = replayableApp({
      slots: { count: { value: 0 } },
      reducers: [
        {
          name: "boom",
          event: { kind: "ui", ev: "click" },
          apply: () => {
            throw new Error("boom in replay", { cause: new Error("root disk") });
          },
        },
      ],
    });
    const events: ReplayEvent[] = [];
    const report = replayInto(app, [panicEpisode], (ev) => {
      events.push(ev);
      return "continue";
    });

    const panic = events.find((e) => e.kind === "panic");
    if (panic?.kind !== "panic") throw new Error("no panic event was emitted");
    expect(panic.message).toBe("boom in replay");
    expect(panic.category).toBe("reducer");
    // A throw that carried no location is attributed to the reducer that threw it.
    expect(panic.location).toBe(`reducer "boom"`);
    expect(panic.stack).toMatch(/at .+/);
    expect(panic.cause?.[0]?.message).toBe("root disk");

    expect(report.panics).toHaveLength(1);
    expect(report.panics[0]!.stack).toMatch(/at .+/);
    expect(report.panics[0]!.category).toBe("reducer");
  });
});

describe("a render panic the log recorded", () => {
  const BOOM = { kind: "panic", message: "no secret", category: "tile-render", ts: 3 } as const;
  const clicked = (...panics: EpisodeLogEntry["steps"]): EpisodeLogEntry => ({
    id: "ep_1",
    trigger: { kind: "ui.click", target: "RevealBtn", ts: 1 },
    steps: [{ kind: "reducer", name: "reveal", "slot-diffs": [], emits: [], ts: 2 }, ...panics],
    status: "panic",
  });
  const revealing = () =>
    replayableApp({
      slots: { shown: { value: false } },
      reducers: [
        {
          name: "reveal",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: { shown: true }, emits: [] }),
        },
      ],
    });
  const replayed = (episode: EpisodeLogEntry, untilStep?: number) => {
    const events: ReplayEvent[] = [];
    const observe = (ev: ReplayEvent) => {
      events.push(ev);
      return "continue" as const;
    };
    const report = replayInto(revealing(), [episode], observe, {}, untilStep);
    return { report, events, end: events.find((e) => e.kind === "episode-end") };
  };

  it("is reported where the episode ends, since replay renders nothing", () => {
    const { report, end } = replayed(
      clicked(
        { ...BOOM, location: "Report", tile: "Report", handled: true },
        { ...BOOM, location: "render", tile: "Page" },
        { ...BOOM, location: "reconcile" },
      ),
    );
    expect(end).toMatchObject({
      renderPanics: [
        { message: "no secret", at: "Report", handled: true },
        { message: "no secret", at: "Page", handled: false },
        { message: "no secret", at: "reconcile", handled: false },
      ],
    });
    expect(report.panics).toEqual([]);
  });

  it("is not a step --until-step counts", () => {
    const { report, events } = replayed(clicked({ ...BOOM, location: "render", tile: "Page" }), 2);
    expect(events.map((e) => e.kind)).toEqual(["episode-start", "reducer", "signal-update"]);
    expect(report.stoppedAt).toBe(2);
  });

  it("is reported for a bound control's write as well", () => {
    const { end } = replayed({
      id: "ep_1",
      trigger: { kind: "ui.input", target: "shown", ts: 1 },
      steps: [
        { kind: "bind", slot: "shown", value: true, "slot-diffs": [], ts: 2 },
        { ...BOOM, location: "render", tile: "Page" },
      ],
      status: "panic",
    });
    expect(end).toMatchObject({ renderPanics: [{ at: "Page", handled: false }] });
  });

  it("is not reported for a panic of another category", () => {
    const { end } = replayed(
      clicked({ kind: "panic", message: "no such effect", category: "effect", ts: 3 }),
    );
    expect(end).not.toHaveProperty("renderPanics");
  });
});
