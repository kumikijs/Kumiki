import type { AppShape, EffectSpec, Episode, MountedApp, ReducerSpec } from "@kumikijs/runtime";
import { createEpisodeLogger, runScenario, smoke } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer, userTile } from "./helpers/app.ts";
import { captureConsole, firstLine } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

/** What taking the app's `visibilitychange` listener off does once it has taken it off. */
type Fault = "throws" | "logs an error" | "logs an error, then throws";

const STUCK = "listener stuck";
const LOGGED = "listener came off late";
const REFUSED = "log refused";
const NO_KEY = "no key";

/** The logger hooks a host can hand a run, each of which disposing can make throw. */
type Hook = "onCommit" | "onEpisode";

/**
 * An app that renders the user tile `A` and listens for `visibilitychange`, which disposing takes
 * off, with `more` reducers besides.
 */
function listeningApp(...more: ReducerSpec[]): AppShape {
  return bareApp({
    reducers: [lifecycleReducer("app.visible", () => ({ slots: {}, emits: [] })), ...more],
    root: () => userTile("A"),
  });
}

/**
 * Make taking a `visibilitychange` listener off take it off and then do `fault`, and hand back the
 * type of each listener taken off.
 */
function faultOnRemoval(fault: Fault): string[] {
  const removed: string[] = [];
  const remove = document.removeEventListener.bind(document);
  vi.spyOn(document, "removeEventListener").mockImplementation((type, listener, options) => {
    remove(type, listener, options);
    removed.push(type);
    if (type !== "visibilitychange") return;
    if (fault !== "throws") console.error(LOGGED);
    if (fault !== "logs an error") throw new Error(STUCK);
  });
  return removed;
}

/** A logger whose `hook` throws {@link REFUSED} when it is handed an episode with a cancel. */
function refusingLogger(hook: Hook) {
  return createEpisodeLogger({
    [hook]: (ep: Episode) => {
      if (ep.steps.some((s) => s.kind === "effect-cancel")) throw new Error(REFUSED);
    },
  });
}

/** A save whose debounce holds it back for the rest of the run, so disposing cancels it. */
const heldSave: EffectSpec = {
  name: "save",
  cap: "storage.write",
  policy: { kind: "debounce", ms: 60_000 },
  invoke: async () => ({ kind: "ok", value: null }),
};

/**
 * An app whose `tile.mount("A")` reducer, a step of the mount after the lifecycle listeners are
 * on, emits {@link heldSave} and then an emit whose key throws {@link NO_KEY}, so the mount throws
 * once the app has started and stops it, cancelling the save.
 */
function startedApp(): AppShape {
  return {
    ...listeningApp(
      lifecycleReducer('tile.mount("A")', () => ({
        slots: {},
        emits: [
          { effect: "save", args: [null] },
          { effect: "broken", args: [null] },
        ],
      })),
    ),
    caps: ["storage.write"],
    effects: { save: heldSave, broken: keylessEffect("broken", () => new Error(NO_KEY)) },
  };
}

/** One step that passes whenever the app rendered. */
const SHOWN = { steps: [{ label: "shown", expect: { domIncludes: ["A"] } }] };

// For each fault, what runScenario's dispose step holds and what smoke's dispose issues say: what
// disposing logged, then what it threw.
const DISPOSED: [Fault, string[], string[]][] = [
  ["throws", [`dispose threw: ${STUCK}`], [STUCK]],
  ["logs an error", [LOGGED], [LOGGED]],
  ["logs an error, then throws", [LOGGED, `dispose threw: ${STUCK}`], [LOGGED, STUCK]],
];

describe("runScenario reports what disposing its mount throws or logs", () => {
  it.each(
    DISPOSED,
  )("when taking a listener off %s, ends with a failed dispose step after the steps it ran", async (fault, errors) => {
    const removed = faultOnRemoval(fault);

    const report = await runScenario(listeningApp(), root, SHOWN, { settleMs: 0 });

    expect(removed).toContain("visibilitychange");
    expect(report.ok).toBe(false);
    expect(report.steps.map((s) => [s.label ?? s.action, s.ok, s.errors])).toEqual([
      ["shown", true, []],
      ["dispose", false, errors],
    ]);
  });

  it("puts the mount's step first and the dispose step last when both report", async () => {
    faultOnRemoval("throws");
    const loud = lifecycleReducer("app.start", () => {
      console.error("started badly");
      return { slots: {}, emits: [] };
    });

    const report = await runScenario(listeningApp(loud), root, SHOWN, { settleMs: 0 });

    expect(report.steps.map((s) => [s.label ?? s.action, s.ok, s.errors])).toEqual([
      ["mount", false, ["started badly"]],
      ["shown", true, []],
      ["dispose", false, [`dispose threw: ${STUCK}`]],
    ]);
  });

  it.each<Hook>([
    "onCommit",
    "onEpisode",
  ])("ends with what a logger's %s threw as disposing committed the episode of a request it cancelled", async (hook) => {
    const logger = refusingLogger(hook);
    const app = bareApp({
      caps: ["storage.write"],
      effects: { save: heldSave },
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
    expect(report.steps.map((s) => [s.label ?? s.action, s.ok, s.errors])).toEqual([
      ["edits", true, []],
      ["dispose", false, [`dispose threw: ${REFUSED}`]],
    ]);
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
  // `firstLine`, since smoke follows a throw's message with the frame it came from.
  it.each(
    DISPOSED,
  )("when taking a listener off %s, as issues of the dispose phase that fail the run", async (fault, _, messages) => {
    const removed = faultOnRemoval(fault);

    const report = await smoke(listeningApp(), root, { settleMs: 0 });

    expect(removed).toContain("visibilitychange");
    expect(report).toMatchObject({ ok: false, mounted: true, rendered: true, interactions: 0 });
    expect(report.issues.map((i) => [i.phase, firstLine(i.message)])).toEqual(
      messages.map((m) => ["dispose", m]),
    );
  });

  it("lists the dispose phase's issues after those of the run", async () => {
    faultOnRemoval("throws");
    const app: AppShape = listeningApp({
      name: "warn",
      selector: { tile: "Warn" },
      event: { kind: "ui", ev: "click" },
      apply: () => {
        console.error("warned");
        return { slots: {}, emits: [] };
      },
    });
    app.root = () => ({
      kind: "button",
      text: "Warn",
      props: { _tile: "Warn", onClick: () => (app as MountedApp)._dispatch("warn", {}) },
    });

    const report = await smoke(app, root, { settleMs: 0 });

    expect(report.issues.map((i) => [i.phase, firstLine(i.message)])).toEqual([
      ["interaction", "warned"],
      ["dispose", STUCK],
    ]);
  });
});

describe("a run whose mount throws once the app has started", () => {
  const stopping = (thrown: string): string =>
    `[kumiki] error in disposing the app its mount threw on: ${thrown}`;

  it("runScenario keeps what a logger hook threw as the mount stopped the app on the mount step, before the mount's own throw", async () => {
    const report = await runScenario(startedApp(), root, SHOWN, {
      settleMs: 0,
      episodeLogger: refusingLogger("onEpisode"),
    });

    expect(report.ok).toBe(false);
    // `firstLine`, since the runtime reports a throw with its stack under it.
    expect(report.steps.map((s) => [s.label ?? s.action, s.errors.map(firstLine)])).toEqual([
      ["mount", [stopping(REFUSED), `mount threw: ${NO_KEY}`]],
    ]);
  });

  it.each<[string, (app: AppShape) => Promise<[string | undefined, string][]>, string]>([
    [
      "runScenario",
      async (app) =>
        (await runScenario(app, root, SHOWN, { settleMs: 0 })).steps.flatMap((s) =>
          s.errors.map((e): [string | undefined, string] => [s.action, firstLine(e)]),
        ),
      `mount threw: ${NO_KEY}`,
    ],
    [
      "smoke",
      async (app) =>
        (await smoke(app, root, { settleMs: 0 })).issues.map((i) => [
          i.phase,
          firstLine(i.message),
        ]),
      NO_KEY,
    ],
  ])("%s reports what taking a listener off threw as the mount stopped the app, then the mount's own throw", async (_, run, mountThrew) => {
    const removed = faultOnRemoval("throws");

    expect(await run(startedApp())).toEqual([
      ["mount", stopping(STUCK)],
      ["mount", mountThrew],
    ]);
    expect(removed).toContain("visibilitychange");
  });
});

describe("a run that throws before its report is built", () => {
  const breaks = (): never => {
    throw new Error("run broke");
  };

  it.each<[string, (app: AppShape, root: HTMLElement) => Promise<unknown>, () => void]>([
    [
      "runScenario",
      (app, root) => runScenario(app, root, SHOWN, { settleMs: 0 }),
      () => vi.spyOn(document, "createTreeWalker").mockImplementation(breaks),
    ],
    [
      "smoke",
      (app, root) => smoke(app, root, { settleMs: 0 }),
      () => Object.defineProperty(root, "textContent", { configurable: true, get: breaks }),
    ],
  ])("under %s still disposes its mount, throws its own throw, and logs what disposing logged and threw", async (_, run, breakIt) => {
    const removed = faultOnRemoval("logs an error, then throws");
    const errors = captureConsole("error");
    breakIt();

    await expect(run(listeningApp(), root)).rejects.toThrow("run broke");
    expect(removed).toContain("visibilitychange");
    expect(errors.map(firstLine)).toEqual([
      LOGGED,
      `[kumiki] error in disposing the mount of a run that threw: ${STUCK}`,
    ]);
  });
});
