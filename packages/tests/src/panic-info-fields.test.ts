import { feature, regression } from "@kumikijs/examples";
import type { AppShape, EpisodeLogger, ScenarioReport } from "@kumikijs/runtime";
import { createEpisodeLogger, panicInfo, runScenario, userPanicInfo } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";

const EXAMPLE = feature("92-panic-boundary");

function rootAtHome(): HTMLElement {
  window.history.replaceState(null, "", "/");
  return freshRoot();
}

/** `Some(x)` unwrapped, or a failure naming what was there instead. */
function some(v: unknown): string {
  expect(v, JSON.stringify(v)).toMatchObject({ _tag: "Some" });
  return (v as { _0: string })._0;
}

/** The example's two ways to panic: the button, and the route. */
const BREAK = {
  render: { click: "#break-render" },
  reducer: { navigate: "/boom" },
} as const;

/**
 * Drive one of the example's two panics, with `logger` attached when one is given.
 * The reducer panic is reported through the error channel, so it is claimed rather than left to fail the run.
 */
async function breakIt(
  how: keyof typeof BREAK,
  logger: EpisodeLogger | null,
): Promise<ScenarioReport> {
  const app: AppShape = await loadApp(EXAMPLE);
  return runScenario(
    app,
    rootAtHome(),
    { steps: [{ do: BREAK[how], expect: { errorIncludes: ["panic in"] } }] },
    logger ? { episodeLogger: logger } : {},
  );
}

describe("episode-id names the episode the panic happened in", () => {
  it("gives app.error an id that is in the log", async () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const report = await breakIt("reducer", logger);
    const id = some(report.steps[0]?.state.caughtEp);
    const ep = logger.list().find((e) => e.id === id);
    // The episode that recorded this panic, not merely some episode.
    expect(ep, `no episode ${id} in the log`).toBeDefined();
    expect(ep?.status).toBe("panic");
    expect(ep?.steps.some((s) => s.kind === "panic")).toBe(true);
  });

  it("gives an error-boundary fallback the same id, rendered", async () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const report = await breakIt("render", logger);
    const id = logger.list().at(-1)?.id;
    expect(id).toMatch(/^ep_/);
    expect(report.steps[0]?.domText).toContain(`fallback episode: ${id}`);
  });

  it("gives each render's error-boundary fallback an id whose episode recorded the panic", async () => {
    let n = 0;
    const logger = createEpisodeLogger({ memoryMax: 10, idGen: () => `ep_${++n}` });
    const app: AppShape = await loadApp(EXAMPLE);
    const report = await runScenario(
      app,
      rootAtHome(),
      { steps: [{ do: BREAK.render }, { do: BREAK.render }] },
      { episodeLogger: logger },
    );
    expect(report.ok, failureDetail(report)).toBe(true);
    const ids: string[] = [];
    for (const step of report.steps) {
      const text = step.domText;
      const id = /fallback episode: (ep_\d+)/.exec(text)?.[1];
      const ep = logger.list().find((e) => e.id === id);
      expect(ep, `no episode ${id} in the log`).toBeDefined();
      const panics = ep?.steps.filter((s) => s.kind === "panic") ?? [];
      expect(panics).toHaveLength(1);
      expect(panics[0]).toMatchObject({
        category: "tile-render",
        location: "Guarded",
        handled: true,
      });
      expect(text).toContain(`fallback message: ${panics[0]?.message}`);
      expect(text).toContain("fallback location: Guarded");
      expect(ep?.status).toBe("panic");
      // Handled: the boundary's panic does not reach app.error.
      expect(step.state.caught).toBe("-");
      ids.push(id ?? "");
    }
    expect(new Set(ids).size).toBe(2);
  });

  it("is None when no episode logger is attached", async () => {
    const report = await breakIt("reducer", null);
    expect(report.steps[0]?.state.caughtEp).toMatchObject({ _tag: "None" });
    expect(report.steps[0]?.domText).toContain("error episode: (none)");
  });
});

describe("a boundary's panic step names the location its fallback names", () => {
  it("is the route target a shell's boundary caught the panic in", async () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const app: AppShape = await loadApp(regression("outlet-error-boundary"));
    const report = await runScenario(
      app,
      rootAtHome(),
      { steps: [{ do: { navigate: "/section/report" } }, { do: { clickText: "break" } }] },
      { episodeLogger: logger },
    );
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(report.steps[1]?.domText).toContain("shell caught: get called on None at Report");
    const last = logger.list().at(-1);
    expect(last?.steps.filter((s) => s.kind === "panic")).toMatchObject([
      { location: "Report", category: "tile-render", handled: true },
    ]);
  });
});

describe("cause carries the nearest reason, not the chain", () => {
  const info = (e: unknown, episodeId?: string): ReturnType<typeof userPanicInfo> =>
    userPanicInfo(panicInfo(e, "tile-render"), "Report", episodeId);

  it("is Some(the nearest cause message)", () => {
    const inner = new Error("the socket closed");
    expect(some(info(new Error("could not load the report", { cause: inner })).cause)).toBe(
      "the socket closed",
    );
  });

  it("is None when the throw carried no cause", () => {
    expect(info(new Error("plain")).cause).toMatchObject({ _tag: "None" });
  });

  it("carries neither the stack nor the links behind the nearest one", () => {
    const root = new Error("the root reason");
    const mid = new Error("the middle", { cause: root });
    const built = info(new Error("outer", { cause: mid }));
    expect(some(built.cause)).toBe("the middle");
    const json = JSON.stringify(built);
    expect(json).not.toContain("the root reason");
    expect(json).not.toContain("at ");
  });

  it("exposes exactly the five fields the type declares", () => {
    expect(Object.keys(info(new Error("x"), "ep_TEST")).sort()).toEqual([
      "category",
      "cause",
      "episode-id",
      "location",
      "message",
    ]);
  });
});

describe("the two payloads cannot drift apart", () => {
  it("the fallback and app.error report the same five field names", async () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const app: AppShape = await loadApp(EXAMPLE);
    const report = await runScenario(
      app,
      rootAtHome(),
      {
        steps: [
          { do: BREAK.render },
          { do: BREAK.reducer, expect: { errorIncludes: ["panic in reducer"] } },
        ],
      },
      { episodeLogger: logger },
    );
    const text = report.steps.map((s) => s.domText).join("\n");
    for (const field of ["message", "location", "category", "episode", "cause"]) {
      expect(text, field).toContain(`fallback ${field}: `);
      expect(text, field).toContain(`error ${field}: `);
    }
    expect(text).not.toContain("undefined");
  });
});
