import type { AppShape, EffectSpec, userPanicInfo } from "@kumikijs/runtime";
import {
  _stdlib,
  _stdlibCore,
  createEpisodeLogger,
  hydrate,
  KumikiPanic,
  mount,
  renderToString,
  replayEpisodes,
} from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { captureConsole, firstLine } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { tick } from "./helpers/time.ts";

type PanicInfo = ReturnType<typeof userPanicInfo>;

const SLOT_PANIC = "Index 5 is out of range for a List of length 2";
const ARG_PANIC = "Index 3 is out of range for a List of length 1";

// What the compiled module computes for `slot n : Int = [1, 2][5]` and `loadNote(["a"][3])`.
const outOfRange = (): unknown => _stdlibCore.index([1, 2], 5);
const argOutOfRange = (): unknown[] => [_stdlibCore.index(["a"], 3)];

/** An effect `name` that records each input it runs with in `ran`. */
function recorded(name: string, ran: string[], policy?: EffectSpec["policy"]): EffectSpec {
  return {
    name,
    cap: "",
    ...(policy ? { policy } : {}),
    invoke: async (input) => {
      ran.push(`${name}(${String(input)})`);
      return { kind: "ok", value: null };
    },
  };
}

/**
 * An app whose slot `n` starts at what `initial` computes and whose `app.init` is `init`, built as
 * the compiled module builds it. `ran` collects each effect that ran and each `app.start`, `seen`
 * what `app.error` is told.
 */
function builtApp(
  initial: () => unknown,
  init: AppShape["init"] = [{ effect: "warm", args: ["a"] }],
  load?: EffectSpec["policy"],
) {
  const ran: string[] = [];
  const seen: PanicInfo[] = [];
  const app: AppShape = bareApp({
    slots: { n: _stdlibCore.slotInitial("n", initial) },
    effects: { warm: recorded("warm", ran), load: recorded("load", ran, load) },
    init,
    reducers: [
      lifecycleReducer("app.error", (s, payload) => {
        seen.push(payload.$event as PanicInfo);
        return { slots: s, emits: [] };
      }),
      lifecycleReducer("app.start", (s) => {
        ran.push("app.start");
        return { slots: s, emits: [] };
      }),
    ],
    root: () => ({ kind: "text", text: `n: ${String(app.live?.n)}` }),
  });
  return { app, ran, seen };
}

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

describe("a slot's initial value, as the app object is built", () => {
  it("is the slot's value when it computes", () => {
    expect(_stdlibCore.slotInitial("n", () => _stdlibCore.index([1, 2], 1))).toEqual({ value: 2 });
  });

  it("leaves the slot with no value when it panics, and keeps the panic, located at the slot", () => {
    const meta = _stdlibCore.slotInitial("n", outOfRange);

    expect(meta).toEqual({ value: undefined, thrown: expect.any(KumikiPanic) });
    expect(meta.thrown).toMatchObject({ message: SLOT_PANIC, location: 'slot "n"' });
  });
});

describe("mounting an app whose slot's initial value panicked", () => {
  it.each([
    ["a panic", outOfRange, `[kumiki] panic in slot "n": ${SLOT_PANIC}`],
    [
      "an error",
      () => {
        throw new Error("boom");
      },
      `[kumiki] error in slot "n": boom`,
    ],
  ])("reports %s to the console once, at the slot, with its stack", (_, initial, line) => {
    const { app } = builtApp(initial);

    const { dispose } = mount(app, root);

    expect(errors.map(firstLine)).toEqual([line]);
    expect(errors[0]).toMatch(/\n {2}at /);
    dispose();
  });

  it("shows the built-in panic display in the app's place, naming the slot", () => {
    const { app } = builtApp(outOfRange);

    const { dispose } = mount(app, root);

    expect(root.textContent).toBe(`Something went wrong: ${SLOT_PANIC}`);
    expect(root.querySelector("[role=alert]")?.getAttribute("data-kumiki-panic")).toBe('slot "n"');
    dispose();
  });

  it("starts nothing: no app.init entry, no app.start, no app.error", async () => {
    const { app, ran, seen } = builtApp(outOfRange);

    const { dispose } = mount(app, root);
    await tick(0);

    expect(ran).toEqual([]);
    expect(seen).toEqual([]);
    dispose();
  });

  it("leaves the host empty once disposed", () => {
    const { app } = builtApp(outOfRange);

    mount(app, root).dispose();

    expect(root.childNodes).toHaveLength(0);
  });

  it("mounts as usual when the initial value computes", async () => {
    const { app, ran } = builtApp(() => _stdlibCore.index([1, 2], 1));

    const { dispose } = mount(app, root);
    await tick(0);

    expect(root.textContent).toBe("n: 2");
    expect([...ran].sort()).toEqual(["app.start", "warm(a)"]);
    expect(errors).toEqual([]);
    dispose();
  });
});

describe("what else starts from a slot's initial value that panicked", () => {
  it("renderToString rejects with that panic", async () => {
    const { app, ran } = builtApp(outOfRange);

    await expect(renderToString(app)).rejects.toMatchObject({
      message: SLOT_PANIC,
      location: 'slot "n"',
    });
    expect(ran).toEqual([]);
  });

  it.each([
    ["a test's reset", (app: AppShape) => _stdlib.resetLive({}, app.slots, {})],
    [
      "a replay",
      (app: AppShape) =>
        replayEpisodes({
          app: {
            live: {},
            slots: app.slots,
            reducers: app.reducers,
            effects: app.effects,
            caps: app.caps,
          },
          episodes: [],
          mocks: {},
          observer: () => "continue",
        }),
    ],
  ])("%s throws that panic", (_, start) => {
    const { app } = builtApp(outOfRange);

    expect(() => start(app)).toThrow(expect.objectContaining({ location: 'slot "n"' }));
  });
});

describe("an app.init entry's arguments, as the app object is built", () => {
  it("are the entry's when they compute", () => {
    expect(_stdlibCore.initEmit("load", () => [_stdlibCore.index(["a"], 0)])).toEqual({
      effect: "load",
      args: ["a"],
    });
  });

  it("leave the entry with what they threw in their place", () => {
    expect(_stdlibCore.initEmit("load", argOutOfRange)).toEqual({
      effect: "load",
      thrown: expect.objectContaining({ message: ARG_PANIC }),
    });
  });
});

describe("mounting an app whose app.init entry's arguments panicked", () => {
  const PANICKED = (): AppShape["init"][number] => _stdlibCore.initEmit("load", argOutOfRange);

  it("leaves the app mounted, and app.start still runs", () => {
    const { app, ran } = builtApp(() => 1, [PANICKED()]);

    const { dispose } = mount(app, root);

    expect(root.textContent).toBe("n: 1");
    expect(ran).toEqual(["app.start"]);
    dispose();
  });

  it.each<[string, EffectSpec["policy"]]>([
    ["no policy", undefined],
    [
      "a latest-per-key policy, whose key reads the arguments",
      { kind: "latest-per-key", keyOf: (arg) => (arg as { id: string }).id },
    ],
  ])("is told to app.error once, as the effect's, under %s", (_, policy) => {
    const { app, seen } = builtApp(() => 1, [PANICKED()], policy);

    const { dispose } = mount(app, root);

    expect(seen).toEqual([
      expect.objectContaining({
        message: ARG_PANIC,
        location: 'effect "load"',
        category: "effect",
        "episode-id": { _tag: "None" },
      }),
    ]);
    dispose();
  });

  it.each([
    ["a panic", argOutOfRange, `[kumiki] panic in effect "load": ${ARG_PANIC}`],
    [
      "an error",
      () => {
        throw new Error("boom");
      },
      `[kumiki] error in effect "load": boom`,
    ],
  ])("reports %s to the console once", (_, args, line) => {
    const { app } = builtApp(() => 1, [_stdlibCore.initEmit("load", args)]);

    const { dispose } = mount(app, root);

    expect(errors.map(firstLine)).toEqual([line]);
    dispose();
  });

  it("runs the entries around it, and not the request its arguments were for", async () => {
    const { app, ran } = builtApp(
      () => 1,
      [{ effect: "warm", args: ["a"] }, PANICKED(), { effect: "warm", args: ["b"] }],
    );

    const { dispose } = mount(app, root);
    await tick(0);

    expect(ran.filter((r) => r !== "app.start")).toEqual(["warm(a)", "warm(b)"]);
    dispose();
  });

  it("names the episode a logger shared with the host has open as the mount runs", () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const open = logger.beginTrigger({ kind: "host" });
    const { app, seen } = builtApp(() => 1, [PANICKED()]);

    const { dispose } = mount(app, root, { episodeLogger: logger });
    logger.endTrigger();

    expect(seen.map((info) => info["episode-id"])).toEqual([{ _tag: "Some", _0: open }]);
    const steps = logger.list().find((e) => e.id === open)?.steps ?? [];
    expect(steps.filter((s) => s.kind === "panic")).toEqual([
      expect.objectContaining({ kind: "panic", message: ARG_PANIC, category: "effect" }),
    ]);
    dispose();
  });
});

describe("rendering an app whose app.init entry's arguments panicked on the server", () => {
  it("records the panic in the bootstrap episode as the effect's, and renders", async () => {
    const { app, ran } = builtApp(
      () => 1,
      [{ effect: "warm", args: ["a"] }, _stdlibCore.initEmit("load", argOutOfRange)],
    );

    const { html, bootstrapEpisode } = await renderToString(app);

    expect(html).toContain("n: 1");
    expect(ran).toEqual(["warm(a)"]);
    expect(bootstrapEpisode.steps.filter((s) => s.kind === "panic")).toEqual([
      expect.objectContaining({
        message: ARG_PANIC,
        location: 'effect "load"',
        category: "effect",
      }),
    ]);
    expect(errors.map(firstLine)).toEqual([`[kumiki] panic in effect "load": ${ARG_PANIC}`]);
  });

  it("reports nothing again on the mount that hydrates it, which runs no app.init", async () => {
    const { app, seen } = builtApp(() => 1, [_stdlibCore.initEmit("load", argOutOfRange)]);
    const rendered = await renderToString(app);
    errors.length = 0;

    const { dispose } = hydrate(app, root, rendered);

    expect(errors).toEqual([]);
    expect(seen).toEqual([]);
    dispose();
  });
});
