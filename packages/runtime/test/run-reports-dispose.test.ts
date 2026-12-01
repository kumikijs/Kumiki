import type { AppShape } from "@kumikijs/runtime";
import { createEpisodeLogger, runScenario, smoke } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

/** What taking the app's `visibilitychange` listener off does as disposing the app gets to it. */
type Fault = "throws" | "logs an error";

const STUCK = "listener stuck";
const FAULTS: Fault[] = ["throws", "logs an error"];

/** An app that renders `ready` and listens for `visibilitychange`, which disposing takes off. */
function listeningApp(): AppShape {
  return bareApp({
    reducers: [lifecycleReducer("app.visible", () => ({ slots: {}, emits: [] }))],
    root: () => ({ kind: "text", text: "ready" }),
  });
}

/** Make taking a `visibilitychange` listener off do `fault` in place of taking it off. */
function faultOnRemoval(fault: Fault): void {
  const remove = document.removeEventListener.bind(document);
  vi.spyOn(document, "removeEventListener").mockImplementation((type, listener, options) => {
    if (type !== "visibilitychange") return remove(type, listener, options);
    if (fault === "throws") throw new Error(STUCK);
    console.error(STUCK);
  });
}

/** The first line of each message: a throw's is followed by the frame it came from. */
const firstLines = (messages: string[]): string[] => messages.map((m) => m.split("\n")[0] ?? "");

describe("runScenario reports what disposing its mount throws or logs", () => {
  it.each<[Fault, string]>([
    ["throws", `dispose threw: ${STUCK}`],
    ["logs an error", STUCK],
  ])("when taking a listener off %s, ends with a failed dispose step after the steps it ran", async (fault, error) => {
    faultOnRemoval(fault);

    const report = await runScenario(
      listeningApp(),
      root,
      { steps: [{ label: "shown", expect: { noErrors: true, domIncludes: ["ready"] } }] },
      { settleMs: 0 },
    );

    expect(report.ok).toBe(false);
    expect(report.steps.map((s) => [s.label ?? s.action, s.ok])).toEqual([
      ["shown", true],
      ["dispose", false],
    ]);
    expect(firstLines(report.steps[1]?.errors ?? [])).toEqual([error]);
  });

  it("ends with what a logger hook threw as disposing committed the episode of a request it cancelled", async () => {
    const logger = createEpisodeLogger({
      onEpisode: (ep) => {
        if (ep.steps.some((s) => s.kind === "effect-cancel")) throw new Error("log refused");
      },
    });
    const app = bareApp({
      caps: ["storage.write"],
      effects: {
        save: {
          name: "save",
          cap: "storage.write",
          policy: { kind: "debounce", ms: 60_000 },
          invoke: async () => ({ kind: "ok", value: null }),
        },
      },
      reducers: [
        {
          name: "edit",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: {}, emits: [{ effect: "save", args: [null] }] }),
        },
      ],
      root: () => ({ kind: "text", text: "ready" }),
    });

    const report = await runScenario(
      app,
      root,
      { steps: [{ label: "edits", do: { dispatch: "edit" }, expect: { noErrors: true } }] },
      { settleMs: 0, episodeLogger: logger },
    );

    expect(report.ok).toBe(false);
    expect(report.steps.map((s) => [s.label ?? s.action, s.ok])).toEqual([
      ["edits", true],
      ["dispose", false],
    ]);
    expect(firstLines(report.steps[1]?.errors ?? [])).toEqual(["dispose threw: log refused"]);
    expect(logger.list().map((ep) => ep.steps.map((s) => s.kind))).toEqual([
      ["reducer", "effect-start", "effect-cancel"],
    ]);
  });

  it("adds no step when disposing reports nothing, though the step before it reported an error", async () => {
    const app = bareApp({
      reducers: [
        {
          name: "warn",
          event: { kind: "ui", ev: "click" },
          apply: () => {
            console.error("expected trouble");
            return { slots: {}, emits: [] };
          },
        },
      ],
      root: () => ({ kind: "text", text: "ready" }),
    });

    const report = await runScenario(
      app,
      root,
      {
        steps: [
          {
            label: "warns",
            do: { dispatch: "warn" },
            expect: { errorIncludes: ["expected trouble"] },
          },
        ],
      },
      { settleMs: 0 },
    );

    expect(report.ok).toBe(true);
    expect(report.steps.map((s) => s.label ?? s.action)).toEqual(["warns"]);
  });
});

describe("smoke reports what disposing its mount throws or logs", () => {
  it.each(
    FAULTS,
  )("when taking a listener off %s, as an issue of the dispose phase that fails the run", async (fault) => {
    faultOnRemoval(fault);

    const report = await smoke(listeningApp(), root, { settleMs: 0 });

    expect(report).toMatchObject({ ok: false, mounted: true, rendered: true, interactions: 0 });
    expect(report.issues.map((i) => [i.phase, firstLines([i.message])[0]])).toEqual([
      ["dispose", STUCK],
    ]);
  });
});

describe("a run that throws before its report is built", () => {
  it.each<[string, (app: AppShape, root: HTMLElement) => Promise<unknown>]>([
    [
      "runScenario",
      (app, root) =>
        runScenario(
          app,
          root,
          { steps: [{ expect: { domIncludes: ["ready"] } }] },
          { settleMs: 0 },
        ),
    ],
    ["smoke", (app, root) => smoke(app, root, { settleMs: 0 })],
  ])("under %s still disposes its mount, and its own throw reaches the caller, not disposing's", async (_, run) => {
    faultOnRemoval("throws");
    Object.defineProperty(root, "textContent", {
      configurable: true,
      get: () => {
        throw new Error("run broke");
      },
    });

    await expect(run(listeningApp(), root)).rejects.toThrow("run broke");
    expect(root.childNodes).toHaveLength(0);
  });
});
