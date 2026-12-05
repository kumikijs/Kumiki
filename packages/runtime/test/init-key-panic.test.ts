import type { AppShape, EffectSpec, userPanicInfo } from "@kumikijs/runtime";
import { createEpisodeLogger, KumikiPanic, mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer } from "./helpers/app.ts";
import { captureConsole, firstLine } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { tick } from "./helpers/time.ts";

type PanicInfo = ReturnType<typeof userPanicInfo>;

const NO_KEY = "get called on None";

/** An effect `name` that records each input it runs with in `ran`. */
function recorded(effect: EffectSpec, ran: string[]): EffectSpec {
  return {
    ...effect,
    invoke: async (input) => {
      ran.push(`${effect.name}(${String(input)})`);
      return { kind: "ok", value: null };
    },
  };
}

/**
 * An app whose `load` is `latest-per-key` with a key that throws `thrown`, beside a `warm` with no
 * policy, mounted with `init`. `seen` collects what `app.error` is told and `started` each
 * `app.start`.
 */
function initApp(init: AppShape["init"], thrown: () => unknown = () => new KumikiPanic(NO_KEY)) {
  const ran: string[] = [];
  const seen: PanicInfo[] = [];
  const started: string[] = [];
  const app = bareApp({
    effects: {
      load: recorded(keylessEffect("load", thrown), ran),
      warm: recorded(
        { name: "warm", cap: "", invoke: async () => ({ kind: "ok", value: null }) },
        ran,
      ),
    },
    init,
    reducers: [
      lifecycleReducer("app.error", (s, payload) => {
        seen.push(payload.$event as PanicInfo);
        return { slots: s, emits: [] };
      }),
      lifecycleReducer("app.start", (s) => {
        started.push("app.start");
        return { slots: s, emits: [] };
      }),
    ],
    root: () => ({ kind: "text", text: "mounted" }),
  });
  return { app, ran, seen, started };
}

const LOAD = { effect: "load", args: ["x"] };

let errors: string[];
let root: HTMLElement;

beforeEach(() => {
  errors = captureConsole("error");
  root = freshRoot();
});

afterEach(() => {
  root.remove();
  vi.restoreAllMocks();
});

describe("a throw from the key of an app.init entry's latest-per-key policy", () => {
  it("leaves the app mounted, and app.start still runs", () => {
    const { app, started } = initApp([LOAD]);

    const { dispose } = mount(app, root);

    expect(root.textContent).toBe("mounted");
    expect(started).toEqual(["app.start"]);
    dispose();
  });

  it("is told to app.error once, as the effect's, with no episode to name", () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const { app, seen } = initApp([LOAD]);

    const { dispose } = mount(app, root, { episodeLogger: logger });

    expect(seen).toEqual([
      expect.objectContaining({
        message: NO_KEY,
        location: 'effect "load"',
        category: "effect",
        "episode-id": { _tag: "None" },
      }),
    ]);
    // No episode is open while `app.init` is dispatched, so none holds a step for it.
    expect(logger.list().flatMap((e) => e.steps.filter((s) => s.kind === "panic"))).toEqual([]);
    dispose();
  });

  it.each([
    ["a panic", () => new KumikiPanic(NO_KEY), `[kumiki] panic in effect "load": ${NO_KEY}`],
    ["an error", () => new Error(NO_KEY), `[kumiki] error in effect "load": ${NO_KEY}`],
  ])("reports %s to the console once", (_, thrown, line) => {
    const { app } = initApp([LOAD], thrown);

    const { dispose } = mount(app, root);

    expect(errors.map(firstLine)).toEqual([line]);
    dispose();
  });

  it("runs the entries around it, and not the request its key was for", async () => {
    const { app, ran } = initApp([
      { effect: "warm", args: ["a"] },
      LOAD,
      { effect: "warm", args: ["b"] },
    ]);

    const { dispose } = mount(app, root);
    await tick(0);

    expect(ran).toEqual(["warm(a)", "warm(b)"]);
    dispose();
  });

  it("is read once for an entry whose key does not throw", async () => {
    const reads: unknown[] = [];
    const { app, ran } = initApp([LOAD]);
    app.effects.load = recorded(
      {
        name: "load",
        cap: "",
        policy: {
          kind: "latest-per-key",
          keyOf: (arg) => {
            reads.push(arg);
            return String(arg);
          },
        },
        invoke: async () => ({ kind: "ok", value: null }),
      },
      ran,
    );

    const { dispose } = mount(app, root);
    await tick(0);

    expect(reads).toEqual(["x"]);
    expect(ran).toEqual(["load(x)"]);
    dispose();
  });

  it("is not read for an entry that already carries its key", async () => {
    const { app, ran, seen } = initApp([{ ...LOAD, key: "x" }]);

    const { dispose } = mount(app, root);
    await tick(0);

    expect(ran).toEqual(["load(x)"]);
    expect(seen).toEqual([]);
    dispose();
  });
});
