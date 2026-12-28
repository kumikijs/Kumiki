import type { AppShape, Episode, EpisodeLogger, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { createEpisodeLogger, mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer, userTile } from "./helpers/app.ts";
import { captureConsole, firstLine } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
  type LoggedMount,
  mountLogged,
  SINK_DOWN,
  throwingLogger,
} from "./helpers/episode-apps.ts";
import { watchGlobals } from "./helpers/globals.ts";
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

  it("fires tile.mount each time a user-tile-named node appears, and tile.unmount each time it leaves", () => {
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
    visible = true;
    app._rerender?.();
    expect(events).toEqual(["mount", "unmount", "mount"]);
    visible = false;
    app._rerender?.();
    expect(events).toEqual(["mount", "unmount", "mount", "unmount"]);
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

describe("runtime: a tile.mount or tile.unmount reducer that changes which tiles are on screen", () => {
  type Change = (shown: Set<string>) => void;

  interface Scene {
    name: string;
    /** The user tiles of the column, in tree order. */
    order: string[];
    /** The user tile each tile's whole body is (`tile Outer = Inner`). */
    bodies?: Record<string, string>;
    /** The tiles the first render shows. */
    initially: string[];
    /** The change the reducer recording each event makes. */
    on?: Record<string, Change>;
    /**
     * More reducers, each after the recording one on its event: it records `label`, then makes
     * `change`.
     */
    also?: Array<{ event: string; label: string; change?: Change }>;
    /** The changes made once mounted, each rendered in turn. */
    afterwards?: Change[];
    /** What was recorded, in order. */
    fired: string[];
  }

  let root: HTMLElement;

  beforeEach(() => {
    root = freshRoot();
  });
  afterEach(() => {
    root.remove();
  });

  const sceneApp = (scene: Scene, shown: Set<string>, events: string[]): AppShape => {
    const { order, bodies = {}, on = {}, also = [] } = scene;
    const step = (event: string, label: string, change: Change | undefined): ReducerSpec =>
      lifecycleReducer(event, (s) => {
        events.push(label);
        change?.(shown);
        return { slots: s, emits: [] };
      });
    const names = [...new Set([...order, ...Object.values(bodies)])];
    const tile = (name: string): TileNode => {
      const body = bodies[name];
      return body ? { ...userTile(name), props: { _tile: [name, body] } } : userTile(name);
    };
    return baseApp({
      reducers: [
        ...names.flatMap((name) =>
          [`tile.mount("${name}")`, `tile.unmount("${name}")`].map((event) =>
            step(event, event, on[event]),
          ),
        ),
        ...also.map(({ event, label, change }) => ({ ...step(event, label, change), name: label })),
      ],
      root: () =>
        ({ kind: "column", children: order.filter((n) => shown.has(n)).map(tile) }) as TileNode,
    });
  };

  it.each<Scene>([
    {
      name: "fires neither event for a tile a sibling's tile.mount reducer hides before its own fires",
      order: ["A", "B"],
      initially: ["A", "B"],
      on: { 'tile.mount("A")': (s) => s.delete("B") },
      fired: ['tile.mount("A")'],
    },
    {
      name: "fires tile.mount for a tile shown in place of one a tile.mount reducer hides",
      order: ["A", "B", "C"],
      initially: ["A", "B"],
      on: {
        'tile.mount("A")': (s) => {
          s.delete("B");
          s.add("C");
        },
      },
      fired: ['tile.mount("A")', 'tile.mount("C")'],
    },
    {
      name: "fires tile.mount for a tile a tile.mount reducer shows in that reducer's render, ahead of the siblings still owed",
      order: ["A", "B", "C"],
      initially: ["A", "B"],
      on: { 'tile.mount("A")': (s) => s.add("C") },
      fired: ['tile.mount("A")', 'tile.mount("C")', 'tile.mount("B")'],
    },
    {
      name: "fires tile.unmount after tile.mount for a tile its own tile.mount reducer hides",
      order: ["A"],
      initially: ["A"],
      on: { 'tile.mount("A")': (s) => s.delete("A") },
      fired: ['tile.mount("A")', 'tile.unmount("A")'],
    },
    {
      name: "runs every reducer on one tile.mount before a sibling's, though each one renders",
      order: ["A", "B"],
      initially: ["A", "B"],
      also: [{ event: 'tile.mount("A")', label: "again A" }],
      fired: ['tile.mount("A")', "again A", 'tile.mount("B")'],
    },
    {
      name: "fires a sibling's owed tile.mount once, at its turn, when the reducers on one tile.mount hide it and show it again",
      order: ["A", "B"],
      initially: ["A", "B"],
      also: [
        { event: 'tile.mount("A")', label: "hide B", change: (s) => s.delete("B") },
        { event: 'tile.mount("A")', label: "show B", change: (s) => s.add("B") },
        { event: 'tile.mount("A")', label: "again A" },
      ],
      fired: ['tile.mount("A")', "hide B", "show B", "again A", 'tile.mount("B")'],
    },
    {
      name: "fires tile.mount for a tile it never fired for, once that tile is shown again",
      order: ["A", "B"],
      initially: ["A", "B"],
      on: { 'tile.mount("A")': (s) => s.delete("B") },
      afterwards: [(s) => s.add("B"), (s) => s.delete("B")],
      fired: ['tile.mount("A")', 'tile.mount("B")', 'tile.unmount("B")'],
    },
    {
      name: "fires the tile.unmounts of tiles leaving together in tree order, whatever order they mounted in",
      order: ["A", "B"],
      initially: ["B"],
      afterwards: [(s) => s.add("A"), (s) => s.clear()],
      fired: ['tile.mount("B")', 'tile.mount("A")', 'tile.unmount("A")', 'tile.unmount("B")'],
    },
    {
      name: "fires the tile.unmounts of tiles leaving together in tree order in a render a tile.mount reducer starts",
      order: ["Y", "X"],
      initially: ["X"],
      on: { 'tile.mount("Y")': (s) => s.clear() },
      afterwards: [(s) => s.add("Y")],
      fired: ['tile.mount("X")', 'tile.mount("Y")', 'tile.unmount("Y")', 'tile.unmount("X")'],
    },
    {
      name: "fires an outer tile's tile.unmount before its inner tile's in a render a tile.mount reducer starts, though the inner one mounted first",
      order: ["Outer", "Inner"],
      bodies: { Outer: "Inner" },
      initially: ["Inner"],
      on: { 'tile.mount("Outer")': (s) => s.delete("Outer") },
      afterwards: [
        (s) => {
          s.delete("Inner");
          s.add("Outer");
        },
      ],
      fired: [
        'tile.mount("Inner")',
        'tile.mount("Outer")',
        'tile.unmount("Outer")',
        'tile.unmount("Inner")',
      ],
    },
    {
      name: "fires tile.mount again for a tile its own tile.unmount reducer shows again",
      order: ["A"],
      initially: ["A"],
      on: { 'tile.unmount("A")': (s) => s.add("A") },
      afterwards: [(s) => s.delete("A")],
      fired: ['tile.mount("A")', 'tile.unmount("A")', 'tile.mount("A")'],
    },
    {
      name: "fires neither event for a tile a sibling's tile.unmount reducer shows again before its own tile.unmount fires",
      order: ["A", "B"],
      initially: ["A", "B"],
      on: { 'tile.unmount("A")': (s) => s.add("B") },
      afterwards: [(s) => s.clear(), (s) => s.delete("B")],
      fired: ['tile.mount("A")', 'tile.mount("B")', 'tile.unmount("A")', 'tile.unmount("B")'],
    },
    {
      name: "fires a sibling's owed tile.unmount once, at its turn, when the reducers on one tile.unmount show it again and hide it",
      order: ["A", "B"],
      initially: ["A", "B"],
      on: { 'tile.unmount("A")': (s) => s.add("B") },
      also: [{ event: 'tile.unmount("A")', label: "hide B", change: (s) => s.delete("B") }],
      afterwards: [(s) => s.clear()],
      fired: [
        'tile.mount("A")',
        'tile.mount("B")',
        'tile.unmount("A")',
        "hide B",
        'tile.unmount("B")',
      ],
    },
  ])("$name", (scene) => {
    const events: string[] = [];
    const shown = new Set(scene.initially);
    const app = sceneApp(scene, shown, events);
    const { dispose } = mount(app, root);
    onTestFinished(dispose);
    for (const change of scene.afterwards ?? []) {
      change(shown);
      app._rerender?.();
    }
    expect(events).toEqual(scene.fired);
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
      root: () => ({ kind: "column", children: shown.map(userTile) }) as TileNode,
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
      root: () => userTile("A"),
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
  const STEPS = ["app.start", 'route.enter("/")', 'tile.mount("A")'];
  const SERVED = "<p>served</p>";
  const BOOTSTRAP: Episode = {
    id: "e",
    trigger: { kind: "ssr.hydrate", ts: 0 },
    steps: [],
    status: "completed",
  };

  /**
   * An app on the routes `/` and `/b` that has each part a mount starts: an `app.init` request
   * still running when the mount ends, a 5ms timer, `app.online` and `app.visible` listeners and
   * the router. Its one reducer on `event`, a step of the mount, adds one to the slot `count` and
   * records the value it read in `counts`; until `recover` it then throws past its body, emitting
   * that request again and then an effect whose key throws {@link NO_KEY}. Each reducer records
   * its event in `ran`, and each request the signal it was handed in `requests`. With
   * `loadingOn`, a reducer on that event emits the request too, on an episode of its own.
   */
  function startedApp(event: string, loadingOn?: string) {
    const ran: string[] = [];
    const counts: number[] = [];
    const requests: (AbortSignal | undefined)[] = [];
    let failing = true;
    const reducer = (name: string, on: ReducerSpec["event"]): ReducerSpec => ({
      name,
      event: on,
      apply: (s) => {
        ran.push(name);
        return { slots: s, emits: [] };
      },
    });
    const on = (name: string): ReducerSpec => reducer(name, { kind: "lifecycle", name });
    const app: AppShape = baseApp({
      slots: { count: { value: 0 } },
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
        lifecycleReducer(event, (s) => {
          ran.push(event);
          const count = s.count as number;
          counts.push(count);
          const emits = [
            { effect: "load", args: [] },
            { effect: "save", args: [] },
          ];
          return { slots: { ...s, count: count + 1 }, emits: failing ? emits : [] };
        }),
        ...(loadingOn
          ? [
              lifecycleReducer(loadingOn, (s) => ({
                slots: s,
                emits: [{ effect: "load", args: [] }],
              })),
            ]
          : []),
        on('route.enter("/b")'),
        on("app.online"),
        on("app.visible"),
        reducer("tick", { kind: "timer", intervalMs: 5 }),
        reducer("load.ok", { kind: "effect", effect: "load", outcome: "ok" }),
      ],
      routes: [
        { pattern: "/", tile: () => userTile("A") },
        { pattern: "/b", tile: () => userTile("B") },
      ],
    });
    return {
      app,
      ran,
      counts,
      requests,
      recover: () => {
        failing = false;
      },
    };
  }

  /**
   * Give each part a mount starts its chance to run: the request, the timer, the listeners, the
   * router.
   */
  async function poke(): Promise<void> {
    await tick(30);
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
    history.replaceState(null, "", "/b");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await tick(0);
  }

  /** Mount `app` again with nothing throwing, torn down once the test has finished. */
  function mountAgain(app: AppShape, recover: () => void): LoggedMount {
    recover();
    history.replaceState(null, "", "/");
    const again = mountLogged(app);
    onTestFinished(again.dispose);
    return again;
  }

  it.each(
    STEPS,
  )("leaves nothing running when the %s reducer throws out of mount, and mounting again runs it again", async (event) => {
    const { app, ran, requests, recover } = startedApp(event);
    const left = watchGlobals();
    expect(thrownBy(() => mount(app, root))).toBe(NO_KEY);
    expect(ran).toEqual([event]);
    expect(left()).toEqual({ intervals: 0, listeners: [] });
    // The `app.init` request and the one the reducer emitted.
    expect(requests.map((signal) => signal?.aborted)).toEqual([true, true]);
    await poke();
    // No result, tick, listener or route change reaches the app the throw left.
    expect(ran).toEqual([event]);
    expect(root.childNodes.length).toBe(0);
    expect(root.hasAttribute("data-kumiki-root")).toBe(false);
    const again = mountAgain(app, recover);
    expect(ran).toEqual([event, event]);
    expect(again.root.textContent).toBe("A");
  });

  it.each(STEPS)("keeps the slots the %s reducer wrote before it threw out of mount", (event) => {
    const { app, counts, recover } = startedApp(event);
    expect(thrownBy(() => mount(app, root))).toBe(NO_KEY);
    mountAgain(app, recover);
    expect(counts).toEqual([0, 1]);
  });

  it.each(
    STEPS,
  )("disposes a hydrating mount whose %s reducer throws, served markup and all", async (event) => {
    const { app, ran, requests } = startedApp(event);
    root.innerHTML = SERVED;
    const left = watchGlobals();
    expect(thrownBy(() => mount(app, root, { hydrate: true, bootstrapEpisode: BOOTSTRAP }))).toBe(
      NO_KEY,
    );
    expect(left()).toEqual({ intervals: 0, listeners: [] });
    // A hydrate skips `app.init`: the one request is the reducer's.
    expect(requests.map((signal) => signal?.aborted)).toEqual([true]);
    await poke();
    expect(ran).toEqual([event]);
    expect(root.childNodes.length).toBe(0);
    expect(root.hasAttribute("data-kumiki-root")).toBe(false);
  });

  it("leaves the target as it was when the mount throws before the app starts", async () => {
    const { app, ran, recover } = startedApp('tile.mount("A")');
    const NO_TOAST = new Error("no toast host");
    root.innerHTML = SERVED;
    const left = watchGlobals();
    const builtins = [
      () => {
        throw NO_TOAST;
      },
    ];
    expect(
      thrownBy(() => mount(app, root, { hydrate: true, bootstrapEpisode: BOOTSTRAP, builtins })),
    ).toBe(NO_TOAST);
    expect(left()).toEqual({ intervals: 0, listeners: [] });
    await poke();
    expect(ran).toEqual([]);
    expect(root.innerHTML).toBe(SERVED);
    expect(root.hasAttribute("data-kumiki-root")).toBe(false);
    expect(mountAgain(app, recover).root.textContent).toBe("A");
  });

  // Which reducer besides `tile.mount`'s emits a request on an episode of its own, how many cancels
  // stopping the app then records, and how many requests are running when it does.
  it.each<[string, string | undefined, number, number]>([
    ["no other reducer", undefined, 1, 2],
    ["app.start", "app.start", 2, 3],
  ])("still stops the app when stopping it throws, reporting each throw and throwing what the mount threw, with %s loading", (_, loadingOn, cancels, running) => {
    const errors = captureConsole("error");
    const { app, requests } = startedApp('tile.mount("A")', loadingOn);
    const base = createEpisodeLogger();
    let cancelled = 0;
    const logger: EpisodeLogger = {
      ...base,
      cancelPendingEffect(token, name) {
        base.cancelPendingEffect(token, name);
        cancelled += 1;
        throw new Error(`${SINK_DOWN} (cancel ${cancelled})`);
      },
    };
    const left = watchGlobals();
    expect(thrownBy(() => mount(app, root, { episodeLogger: logger }))).toBe(NO_KEY);
    expect(errors.map(firstLine)).toEqual(
      Array.from(
        { length: cancels },
        (_, i) =>
          `[kumiki] error in disposing the app its mount threw on: ${SINK_DOWN} (cancel ${i + 1})`,
      ),
    );
    expect(left()).toEqual({ intervals: 0, listeners: [] });
    expect(requests.map((signal) => signal?.aborted)).toEqual(Array(running).fill(true));
    expect(root.childNodes.length).toBe(0);
    expect(root.hasAttribute("data-kumiki-root")).toBe(false);
  });

  const LISTENER_STUCK = new Error("listener stuck");

  // What stops the app, what that throws, and how many requests are running when it does.
  it.each<[string, (started: ReturnType<typeof startedApp>) => unknown, Error, number]>([
    ["the mount that throws", ({ app }) => thrownBy(() => mount(app, root)), NO_KEY, 2],
    [
      "dispose",
      ({ app, recover }) => {
        recover();
        const { dispose } = mount(app, root);
        return thrownBy(dispose);
      },
      LISTENER_STUCK,
      1,
    ],
  ])("runs every step of stopping the app when one of them throws, from %s", (_, stop, thrown, running) => {
    captureConsole("error");
    const started = startedApp('tile.mount("A")');
    const left = watchGlobals();
    // Those of the page's events are the first listeners the teardown takes off.
    vi.mocked(window.removeEventListener).mockImplementationOnce(() => {
      throw LISTENER_STUCK;
    });
    expect(stop(started)).toBe(thrown);
    const added = [...vi.mocked(window.addEventListener).mock.calls];
    onTestFinished(() => {
      for (const [type, fn] of added) window.removeEventListener(type, fn);
    });
    expect(left()).toEqual({ intervals: 0, listeners: ["window:online"] });
    expect(started.requests.map((signal) => signal?.aborted)).toEqual(Array(running).fill(true));
    expect(root.childNodes.length).toBe(0);
    expect(root.hasAttribute("data-kumiki-root")).toBe(false);
  });

  it("throws what the mount threw even when reporting a throw from stopping the app throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("console unavailable");
    });
    const { app } = startedApp('tile.mount("A")');
    const logger = throwingLogger("cancelPendingEffect", () => true);
    const left = watchGlobals();
    expect(thrownBy(() => mount(app, root, { episodeLogger: logger }))).toBe(NO_KEY);
    expect(left()).toEqual({ intervals: 0, listeners: [] });
  });

  it("refuses a hydrate with no bootstrap episode before starting anything", async () => {
    const { app, ran } = startedApp('tile.mount("A")');
    root.innerHTML = SERVED;
    expect(() => mount(app, root, { hydrate: true })).toThrow(/bootstrapEpisode/);
    await poke();
    expect(ran).toEqual([]);
    expect(root.innerHTML).toBe(SERVED);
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

  it("route.error $event names the episode a logger shared with the host has open on the first paint", () => {
    const captured: { event?: Record<string, unknown> } = {};
    let mode: "boom" | "ok" = "boom";
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const open = logger.beginTrigger({ kind: "host" });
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
    const { dispose } = mount(app, root, { episodeLogger: logger });
    logger.endTrigger();
    expect(captured.event?.["episode-id"]).toEqual({ _tag: "Some", _0: open });
    const steps = logger.list().find((e) => e.id === open)?.steps ?? [];
    expect(steps.filter((s) => s.kind === "panic")).toEqual([
      expect.objectContaining({ message: "kaboom", category: "tile-render" }),
    ]);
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
