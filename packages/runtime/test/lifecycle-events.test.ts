import type { AppShape, EpisodeLogger, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { createEpisodeLogger, mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
  type LoggedMount,
  mountLogged,
  SINK_DOWN,
  throwingLogger,
} from "./helpers/episode-apps.ts";
import { thrownBy } from "./helpers/thrown.ts";
import { tick } from "./helpers/time.ts";

const baseApp = (overrides: Partial<AppShape>): AppShape =>
  bareApp({ root: () => ({ kind: "text", text: "x" }), ...overrides });

describe("runtime: tile.mount / tile.unmount", () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = freshRoot();
  });
  afterEach(() => {
    root.remove();
  });

  it("fires tile.mount when a user-tile-named node first appears, and tile.unmount when it leaves", () => {
    const events: string[] = [];
    let visible = true;
    const named = (name: string, child: TileNode): TileNode => ({
      kind: "box",
      children: [child],
      props: { _tile: name },
    });
    const app: AppShape = baseApp({
      reducers: [
        lifecycleReducer('tile.mount("Panel")', (s) => {
          events.push("mount");
          return { slots: s, emits: [] };
        }),
        lifecycleReducer('tile.unmount("Panel")', (s) => {
          events.push("unmount");
          return { slots: s, emits: [] };
        }),
      ],
      root: () =>
        visible
          ? ({
              kind: "column",
              children: [named("Panel", { kind: "text", text: "p" })],
            } as TileNode)
          : ({ kind: "column", children: [{ kind: "text", text: "p" }] } as TileNode),
    });
    const { dispose } = mount(app, root);
    expect(events).toEqual(["mount"]);
    visible = false;
    app._rerender?.();
    expect(events).toEqual(["mount", "unmount"]);
    dispose();
  });

  it("fires for each name a node carries, in the order it lists them", () => {
    const events: string[] = [];
    let visible = true;
    const record = (event: string): ReducerSpec =>
      lifecycleReducer(event, (s) => {
        events.push(event);
        return { slots: s, emits: [] };
      });
    const app: AppShape = baseApp({
      reducers: [
        record('tile.mount("Outer")'),
        record('tile.mount("Inner")'),
        record('tile.unmount("Outer")'),
        record('tile.unmount("Inner")'),
      ],
      root: () =>
        ({
          kind: "column",
          children: visible
            ? [{ kind: "text", text: "p", props: { _tile: ["Outer", "Inner"] } }]
            : [],
        }) as TileNode,
    });
    const { dispose } = mount(app, root);
    expect(events).toEqual(['tile.mount("Outer")', 'tile.mount("Inner")']);
    visible = false;
    app._rerender?.();
    expect(events).toEqual([
      'tile.mount("Outer")',
      'tile.mount("Inner")',
      'tile.unmount("Outer")',
      'tile.unmount("Inner")',
    ]);
    dispose();
  });

  it("does not fire when only built-in tiles appear / disappear", () => {
    const events: string[] = [];
    let showCard = true;
    const app: AppShape = baseApp({
      reducers: [
        lifecycleReducer("tile.mount(card)", (s) => {
          events.push("mount-card");
          return { slots: s, emits: [] };
        }),
      ],
      root: () =>
        showCard
          ? ({ kind: "card", children: [{ kind: "text", text: "x" }] } as TileNode)
          : ({ kind: "text", text: "x" } as TileNode),
    });
    const { dispose } = mount(app, root);
    showCard = false;
    app._rerender?.();
    // Only user tiles carry a `_tile` marker; `card` is a built-in.
    expect(events).toEqual([]);
    dispose();
  });
});

describe("runtime: a lifecycle reducer that throws past its body", () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = freshRoot();
  });
  afterEach(() => {
    root.remove();
    vi.restoreAllMocks();
  });

  const NO_KEY = {
    A: new Error("no key for A"),
    B: new Error("no key for B"),
    C: new Error("no key for C"),
  };
  type Tile = keyof typeof NO_KEY;
  const named = (name: string): TileNode =>
    ({ kind: "box", children: [{ kind: "text", text: name }], props: { _tile: name } }) as TileNode;

  /** Mount `app` with `logger`, torn down once the test has finished, whether it passed or not. */
  function mounted(app: AppShape, logger?: EpisodeLogger): LoggedMount {
    const m = mountLogged(app, logger);
    onTestFinished(m.dispose);
    return m;
  }

  /**
   * `A` and `B` mount while `C` unmounts, in the render `go` starts, or in the first render when
   * `atMount`. Each of their lifecycle reducers, named after its event, records that it ran.
   * Those of the tiles in `emitting` emit an effect whose key throws, so they throw past their
   * bodies.
   */
  function tileApp(opts: { atMount?: boolean; emitting?: Tile[] } = {}) {
    const events: string[] = [];
    let shown: Tile[] = opts.atMount ? ["A", "B"] : ["C"];
    const emitting = new Set(opts.emitting ?? []);
    const record = (event: string, tile: Tile): ReducerSpec => ({
      name: event,
      event: { kind: "lifecycle", name: event },
      apply: (s) => {
        events.push(event);
        return {
          slots: s,
          emits: emitting.has(tile) ? [{ effect: `save${tile}`, args: [tile] }] : [],
        };
      },
    });
    const app: AppShape = baseApp({
      effects: {
        saveA: keylessEffect("saveA", () => NO_KEY.A),
        saveB: keylessEffect("saveB", () => NO_KEY.B),
        saveC: keylessEffect("saveC", () => NO_KEY.C),
      },
      reducers: [
        record('tile.mount("A")', "A"),
        record('tile.mount("B")', "B"),
        record('tile.unmount("C")', "C"),
        {
          name: "go",
          event: { kind: "ui", ev: "click" },
          apply: (s) => {
            shown = ["A", "B"];
            return { slots: s, emits: [] };
          },
        },
      ],
      root: () => ({ kind: "column", children: shown.map(named) }) as TileNode,
    });
    return { app, events };
  }

  const ALL = ['tile.mount("A")', 'tile.mount("B")', 'tile.unmount("C")'];

  it.each([
    {
      source: "the key of what it emitted",
      emitting: ["A"] as Tile[],
      logger: (): EpisodeLogger => createEpisodeLogger(),
      message: "no key for A",
    },
    {
      source: "the episode logger recording it",
      emitting: [] as Tile[],
      logger: (): EpisodeLogger =>
        throwingLogger("recordReducer", (name) => name === 'tile.mount("A")'),
      message: SINK_DOWN,
    },
  ])("runs the render's other tile.mount and tile.unmount reducers when one throws past its body through $source, then hands the throw on", ({
    emitting,
    logger,
    message,
  }) => {
    const { app, events } = tileApp({ emitting });
    const m = mounted(app, logger());
    const e = thrownBy(() => m.dispatch("go", {}));
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(AggregateError);
    expect((e as Error).message).toBe(message);
    expect(events).toEqual(ALL);
    expect(m.root.textContent).toBe("AB");
    // They ran in that render, so the next one owes none of them.
    app._rerender?.();
    expect(events).toEqual(ALL);
  });

  it("hands several throws on as one AggregateError holding each, in the order their reducers ran", () => {
    const { app, events } = tileApp({ emitting: ["C", "A"] });
    const m = mounted(app);
    const e = thrownBy(() => m.dispatch("go", {}));
    expect(e).toBeInstanceOf(AggregateError);
    expect((e as AggregateError).errors).toEqual([NO_KEY.A, NO_KEY.C]);
    expect((e as AggregateError).message).toBe(
      '2 throws after reducer "go": no key for A; no key for C',
    );
    expect(events).toEqual(ALL);
  });

  it("runs every tile.mount reducer of the first render when one throws, then throws it out of mount", () => {
    const { app, events } = tileApp({ atMount: true, emitting: ["A"] });
    expect(thrownBy(() => mount(app, root))).toBe(NO_KEY.A);
    expect(events).toEqual(['tile.mount("A")', 'tile.mount("B")']);
  });

  it("names the tile reducers in the AggregateError the first render throws out of mount", () => {
    const { app, events } = tileApp({ atMount: true, emitting: ["A", "B"] });
    const e = thrownBy(() => mount(app, root));
    expect((e as AggregateError).errors).toEqual([NO_KEY.A, NO_KEY.B]);
    expect((e as AggregateError).message).toBe(
      "2 tile.mount and tile.unmount reducers threw: no key for A; no key for B",
    );
    expect(events).toEqual(['tile.mount("A")', 'tile.mount("B")']);
  });

  /**
   * Two reducers on `event`, `first` and then `second`. Those named in `throwing` throw past their
   * bodies: `first` with `NO_KEY.A`, `second` with `NO_KEY.B`.
   */
  function twoOn(event: string, throwing: string[] = ["first"]) {
    const ran: string[] = [];
    const reducer = (name: string, effect: string): ReducerSpec => ({
      name,
      event: { kind: "lifecycle", name: event },
      apply: (s) => {
        ran.push(name);
        return { slots: s, emits: throwing.includes(name) ? [{ effect, args: [name] }] : [] };
      },
    });
    const app: AppShape = baseApp({
      effects: {
        saveA: keylessEffect("saveA", () => NO_KEY.A),
        saveB: keylessEffect("saveB", () => NO_KEY.B),
      },
      reducers: [reducer("first", "saveA"), reducer("second", "saveB")],
      root: () => named("A"),
    });
    return { app, ran };
  }

  it.each([
    'tile.mount("A")',
    "app.start",
  ])("runs every %s reducer when an earlier one throws past its body, then throws it out of mount", (event) => {
    const { app, ran } = twoOn(event);
    expect(thrownBy(() => mount(app, root))).toBe(NO_KEY.A);
    expect(ran).toEqual(["first", "second"]);
  });

  it.each([
    { event: "app.start", message: "2 app.start reducers threw: no key for A; no key for B" },
    // The event's own label is flattened into the render's, as each throw is taken out of it.
    {
      event: 'tile.mount("A")',
      message: "2 tile.mount and tile.unmount reducers threw: no key for A; no key for B",
    },
  ])("names the reducers in the AggregateError two $event reducers throw out of mount", ({
    event,
    message,
  }) => {
    const { app, ran } = twoOn(event, ["first", "second"]);
    const e = thrownBy(() => mount(app, root));
    expect(e).toBeInstanceOf(AggregateError);
    expect((e as AggregateError).errors).toEqual([NO_KEY.A, NO_KEY.B]);
    expect((e as AggregateError).message).toBe(message);
    expect(ran).toEqual(["first", "second"]);
  });

  it("runs every app.online reducer when an earlier one throws past its body, then hands the throw on", () => {
    const { app, ran } = twoOn("app.online");
    mounted(app);
    expect(thrownBy(() => window.dispatchEvent(new Event("online")))).toBe(NO_KEY.A);
    expect(ran).toEqual(["first", "second"]);
  });
});

describe("runtime: a mount that throws once the app has started", () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = freshRoot();
    history.replaceState(null, "", "/");
  });
  afterEach(() => {
    root.remove();
    history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  });

  const NO_KEY = new Error("no key");
  const named = (name: string): TileNode =>
    ({ kind: "box", children: [{ kind: "text", text: name }], props: { _tile: name } }) as TileNode;

  /**
   * An app on the routes `/` and `/b` that has each part a mount starts: an `app.init` request
   * still running when the mount ends, a 5ms timer, an `app.online` listener and the router. Its
   * one reducer on `event`, a step of the mount, throws past its body until `recover`: it emits
   * that request again, then an effect whose key throws {@link NO_KEY}. Each reducer records its
   * event in `ran`, and each request the signal it was handed in `requests`.
   */
  function startedApp(event: string) {
    const ran: string[] = [];
    const requests: AbortSignal[] = [];
    let failing = true;
    const on = (name: string, throws = false): ReducerSpec => ({
      name,
      event: { kind: "lifecycle", name },
      apply: (s) => {
        ran.push(name);
        const emits = [
          { effect: "load", args: [] },
          { effect: "save", args: [] },
        ];
        return { slots: s, emits: throws && failing ? emits : [] };
      },
    });
    const app: AppShape = baseApp({
      effects: {
        save: keylessEffect("save", () => NO_KEY),
        load: {
          name: "load",
          cap: "",
          invoke: async (_input, _caps, signal) => {
            requests.push(signal);
            await tick(5);
            return { kind: "ok", value: null };
          },
        },
      },
      init: [{ effect: "load", args: [] }],
      reducers: [
        on(event, true),
        on('route.enter("/b")'),
        on("app.online"),
        {
          name: "tick",
          event: { kind: "timer", intervalMs: 5 },
          apply: (s) => (ran.push("tick"), { slots: s, emits: [] }),
        },
        {
          name: "loaded",
          event: { kind: "effect", effect: "load", outcome: "ok" },
          apply: (s) => (ran.push("load.ok"), { slots: s, emits: [] }),
        },
      ],
      routes: [
        { pattern: "/", tile: () => named("A") },
        { pattern: "/b", tile: () => named("B") },
      ],
    });
    return {
      app,
      ran,
      requests,
      recover: () => {
        failing = false;
      },
    };
  }

  /**
   * Start watching what is set on `window`. The function handed back names what is still there:
   * how many of the intervals set since are not cleared, and the type of each listener added since
   * that is still on.
   */
  function watchWindow(): () => { intervals: number; listeners: string[] } {
    const set = vi.spyOn(globalThis, "setInterval");
    const clear = vi.spyOn(globalThis, "clearInterval");
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    return () => {
      const cleared = new Set(clear.mock.calls.map(([handle]) => handle));
      const removed = remove.mock.calls;
      return {
        intervals: set.mock.results.filter((r) => !cleared.has(r.value)).length,
        listeners: add.mock.calls
          .filter(([type, fn]) => !removed.some(([t, f]) => t === type && f === fn))
          .map(([type]) => type),
      };
    };
  }

  /** Give each part a mount starts its chance to run: the request, the timer, the listener, the router. */
  async function poke(): Promise<void> {
    await tick(30);
    window.dispatchEvent(new Event("online"));
    history.replaceState(null, "", "/b");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await tick(0);
  }

  it.each([
    "app.start",
    'route.enter("/")',
    'tile.mount("A")',
  ])("leaves nothing running when the %s reducer throws out of mount, and mounting again starts it over", async (event) => {
    const { app, ran, requests, recover } = startedApp(event);
    const left = watchWindow();
    expect(thrownBy(() => mount(app, root))).toBe(NO_KEY);
    expect(ran).toEqual([event]);
    expect(left()).toEqual({ intervals: 0, listeners: [] });
    // The `app.init` request and the one the reducer emitted.
    expect(requests.map((signal) => signal.aborted)).toEqual([true, true]);
    await poke();
    // No result, tick, listener or route change reaches the app the throw left.
    expect(ran).toEqual([event]);
    expect(root.childNodes.length).toBe(0);
    expect(root.hasAttribute("data-kumiki-root")).toBe(false);
    recover();
    history.replaceState(null, "", "/");
    const again = mountLogged(app);
    onTestFinished(again.dispose);
    expect(ran).toEqual([event, event]);
    expect(again.root.textContent).toBe("A");
  });

  it("still throws what the mount threw when stopping the app throws too, and reports that", () => {
    const errors = captureConsole("error");
    const { app } = startedApp('tile.mount("A")');
    const logger = throwingLogger("cancelPendingEffect", () => true);
    expect(thrownBy(() => mount(app, root, { episodeLogger: logger }))).toBe(NO_KEY);
    expect(errors.map((line) => line.split("\n")[0])).toEqual([
      `[kumiki] error in mount: ${SINK_DOWN}`,
    ]);
    expect(root.hasAttribute("data-kumiki-root")).toBe(false);
  });

  it("refuses a hydrate with no bootstrap episode before starting anything", async () => {
    const { app, ran } = startedApp('tile.mount("A")');
    root.innerHTML = "<p>served</p>";
    expect(thrownBy(() => mount(app, root, { hydrate: true }))).toBeInstanceOf(Error);
    await poke();
    expect(ran).toEqual([]);
    expect(root.innerHTML).toBe("<p>served</p>");
    expect(root.hasAttribute("data-kumiki-root")).toBe(false);
  });
});

describe("runtime: route.error fallback", () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = freshRoot();
  });
  afterEach(() => {
    root.remove();
    vi.restoreAllMocks();
  });

  it("fires route.error(<pattern>) with a tile-render $event when the route's tile throws", () => {
    const captured: { event?: Record<string, unknown> } = {};
    let mode: "boom" | "ok" = "boom";
    const app: AppShape = baseApp({
      reducers: [
        lifecycleReducer('route.error("/")', (s, payload) => {
          captured.event = payload.$event as Record<string, unknown>;
          mode = "ok";
          return { slots: s, emits: [] };
        }),
      ],
      routes: [
        {
          pattern: "/",
          tile: (): TileNode => {
            if (mode === "boom") throw new Error("kaboom");
            return { kind: "text", text: "recovered" };
          },
        },
      ],
    });
    const { dispose } = mount(app, root);
    expect(captured.event?.message).toBe("kaboom");
    expect(captured.event?.pattern).toBe("/");
    expect(captured.event?.category).toBe("tile-render");
    expect(captured.event).not.toHaveProperty("stack");
    expect(captured.event?.cause).toEqual({ _tag: "None" });
    expect(root.textContent).toContain("recovered");
    dispose();
  });

  it("fires route.error once for a render that stays broken, and shows the panic display", () => {
    let fired = 0;
    const app: AppShape = baseApp({
      reducers: [
        lifecycleReducer('route.error("/")', (s) => {
          fired++;
          return { slots: s, emits: [] };
        }),
      ],
      routes: [
        {
          pattern: "/",
          tile: (): TileNode => {
            throw new Error("kaboom");
          },
        },
      ],
    });
    const { dispose } = mount(app, root);
    expect(fired).toBe(1);
    expect(root.querySelector("[data-kumiki-panic]")).not.toBeNull();
    dispose();
  });

  it("route.error $event carries every declared PanicInfo field", () => {
    const captured: { event?: Record<string, unknown> } = {};
    let mode: "boom" | "ok" = "boom";
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const app: AppShape = baseApp({
      reducers: [
        lifecycleReducer('route.error("/")', (s, payload) => {
          captured.event = payload.$event as Record<string, unknown>;
          mode = "ok";
          return { slots: s, emits: [] };
        }),
      ],
      routes: [
        {
          pattern: "/",
          tile: (): TileNode => {
            if (mode === "boom") throw new Error("kaboom", { cause: new Error("the socket") });
            return { kind: "text", text: "recovered" };
          },
        },
      ],
    });
    const { dispose } = mount(app, root, { episodeLogger: logger });
    expect(captured.event?.location).toBe("render");
    expect(captured.event?.message).toBe("kaboom");
    expect(captured.event?.category).toBe("tile-render");
    expect(captured.event?.pattern).toBe("/");
    expect(captured.event?.cause).toEqual({ _tag: "Some", _0: "the socket" });
    expect(captured.event?.["episode-id"]).toEqual({ _tag: "None" });
    dispose();
  });

  it("reports a throw past a route.error reducer's body as its own, and still runs the next one", () => {
    const errors = captureConsole("error");
    const appErrors: unknown[] = [];
    let mode: "boom" | "ok" = "boom";
    let nextRan = false;
    const routeError = { kind: "lifecycle", name: 'route.error("/")' } as const;
    const app: AppShape = baseApp({
      effects: { save: keylessEffect("save", () => new Error("no key for this page")) },
      reducers: [
        {
          name: "recover",
          event: routeError,
          apply: (s) => {
            mode = "ok";
            return { slots: s, emits: [{ effect: "save", args: ["page"] }] };
          },
        },
        {
          name: "note",
          event: routeError,
          apply: (s) => {
            nextRan = true;
            return { slots: s, emits: [] };
          },
        },
        lifecycleReducer("app.error", (s, payload) => {
          appErrors.push(payload.$event);
          return { slots: s, emits: [] };
        }),
      ],
      routes: [
        {
          pattern: "/",
          tile: (): TileNode => {
            if (mode === "boom") throw new Error("kaboom");
            return { kind: "text", text: "recovered" };
          },
        },
      ],
    });
    const { dispose } = mount(app, root);
    expect(nextRan).toBe(true);
    expect(root.textContent).toContain("recovered");
    expect(errors.filter((line) => line.includes('reducer "recover"'))).toEqual([
      expect.stringContaining("no key for this page"),
    ]);
    expect(appErrors).toEqual([
      expect.objectContaining({
        message: "no key for this page",
        location: 'reducer "recover"',
        category: "reducer",
      }),
    ]);
    dispose();
  });
});
