import type {
  AppShape,
  EpisodeLogger,
  MountedApp,
  MountOptions,
  ParsedRoute,
  ReducerSpec,
  TileNode,
} from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer } from "./helpers/app.ts";
import { answer, dialogs } from "./helpers/confirm.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episode-apps.ts";
import { thrownBy } from "./helpers/thrown.ts";
import { tick } from "./helpers/time.ts";

describe("runtime: a route.enter or route.leave reducer that throws past its body", () => {
  let root: HTMLElement;
  let scrolled: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    root = freshRoot();
    scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  });
  afterEach(() => {
    root.remove();
    for (const d of dialogs()) d.remove();
    vi.restoreAllMocks();
  });

  type Reducer = "leaveA1" | "leaveA2" | "enterB1" | "enterB2";
  const NO_KEY: Record<Reducer, Error> = {
    leaveA1: new Error("no key for leaveA1"),
    leaveA2: new Error("no key for leaveA2"),
    enterB1: new Error("no key for enterB1"),
    enterB2: new Error("no key for enterB2"),
  };
  const ALL: Reducer[] = ["leaveA1", "leaveA2", "enterB1", "enterB2"];

  /**
   * Three pages, `/a`, `/b` and `/c`. Leaving `/a` runs `leaveA1` and `leaveA2`, entering `/b`
   * runs `enterB1` and `enterB2`, and entering `/c` runs `enterC`. Each records that it ran. Those
   * in `throwing` emit an effect whose key throws, so they throw past their bodies. With `guard`,
   * `leaveA1` asks before the move; with `redirect`, `enterB1` sends the app on to `/c`. A click
   * on `go` moves to `/b` through the `navigate` effect.
   */
  function routeApp(opts: { throwing?: Reducer[]; guard?: boolean; redirect?: boolean } = {}) {
    const ran: string[] = [];
    const throwing = new Set<string>(opts.throwing ?? []);
    type Emit = { effect: string; args: unknown[] };
    const on = (name: string, event: string, first: () => Emit[] = () => []): ReducerSpec => ({
      name,
      event: { kind: "lifecycle", name: event },
      apply: (s) => {
        ran.push(name);
        const emits = first();
        if (throwing.has(name)) emits.push({ effect: "save", args: [name] });
        return { slots: s, emits };
      },
    });
    const noop = (name: string): ReducerSpec => ({
      name,
      event: { kind: "ui", ev: "click" },
      apply: (s) => ({ slots: s, emits: [] }),
    });
    const page = (text: string) => (): TileNode => ({ kind: "text", text });
    const app: AppShape = bareApp({
      caps: ["nav.push", "nav.replace", "notification.show"],
      effects: { save: keylessEffect("save", (name) => NO_KEY[name as Reducer]) },
      reducers: [
        on("leaveA1", 'route.leave("/a")', () =>
          opts.guard
            ? [
                {
                  effect: "confirm",
                  args: [{ title: "Leave?", message: "", onYes: "goOn", onNo: "stay" }],
                },
              ]
            : [],
        ),
        on("leaveA2", 'route.leave("/a")'),
        on("enterB1", 'route.enter("/b")', () =>
          opts.redirect ? [{ effect: "navigate-replace", args: [{ path: "/c" }] }] : [],
        ),
        on("enterB2", 'route.enter("/b")'),
        on("enterC", 'route.enter("/c")'),
        noop("goOn"),
        noop("stay"),
        {
          name: "go",
          event: { kind: "ui", ev: "click" },
          apply: (s) => ({ slots: s, emits: [{ effect: "navigate", args: [{ path: "/b" }] }] }),
        },
      ],
      routes: [
        { pattern: "/a", tile: page("page a") },
        { pattern: "/b", tile: page("page b") },
        { pattern: "/c", tile: page("page c") },
      ],
    });
    return { app, ran };
  }

  /** Mount `app` under a memory router at `/a`, torn down once the test has finished. */
  function mounted(app: AppShape, options: MountOptions = {}): MountedApp {
    const handle = mount(app, root, { router: "memory", initialPath: "/a", ...options });
    onTestFinished(handle.dispose);
    return app as MountedApp;
  }

  /** A logger that throws as it records `name`, as a host's sink that went offline would. */
  const throwsRecording = (name: Reducer): EpisodeLogger =>
    throwingLogger("recordReducer", (reducer) => reducer === name);

  it.each([
    { reducer: "enterB1" as const, source: "the key of what it emitted" },
    { reducer: "enterB1" as const, source: "the host's episode logger" },
    { reducer: "leaveA1" as const, source: "the key of what it emitted" },
    { reducer: "leaveA1" as const, source: "the host's episode logger" },
  ])("$reducer throwing through $source leaves the event's other reducers to run, and the move is made", ({
    reducer,
    source,
  }) => {
    const byLogger = source === "the host's episode logger";
    const { app, ran } = routeApp({ throwing: byLogger ? [] : [reducer] });
    const m = mounted(app, byLogger ? { episodeLogger: throwsRecording(reducer) } : {});
    scrolled.mockClear();
    const thrown = thrownBy(() => m._navigate("/b"));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(byLogger ? SINK_DOWN : NO_KEY[reducer].message);
    expect(ran).toEqual(ALL);
    expect(app.live?.route).toMatchObject({ path: "/b" });
    expect(root.textContent).toBe("page b");
    expect(scrolled).toHaveBeenCalledWith(0, 0);
  });

  it("hands on every throw of the move as one AggregateError, in the order the reducers ran", () => {
    const { app, ran } = routeApp({ throwing: ["leaveA1", "enterB2"] });
    const m = mounted(app);
    const thrown = thrownBy(() => m._navigate("/b"));
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([NO_KEY.leaveA1, NO_KEY.enterB2]);
    expect((thrown as AggregateError).message).toBe(
      "2 throws moving to /b: no key for leaveA1; no key for enterB2",
    );
    expect(ran).toEqual(ALL);
    expect(root.textContent).toBe("page b");
  });

  it.each([
    { which: "the one throw", throwing: ["enterB1"] as Reducer[], expected: NO_KEY.enterB1 },
    {
      which: "an AggregateError of both",
      throwing: ["enterB1", "enterB2"] as Reducer[],
      expected: expect.objectContaining({
        errors: [NO_KEY.enterB1, NO_KEY.enterB2],
        message: "2 route.enter reducers threw: no key for enterB1; no key for enterB2",
      }),
    },
  ])("runs every route.enter reducer of the initial route before mount throws $which", ({
    throwing,
    expected,
  }) => {
    const { app, ran } = routeApp({ throwing });
    const thrown = thrownBy(() => mount(app, root, { router: "memory", initialPath: "/b" }));
    expect(thrown).toEqual(expected);
    expect(ran).toEqual(["enterB1", "enterB2"]);
  });

  it("still holds a move a guard asked about when another route.leave reducer throws", () => {
    const { app, ran } = routeApp({ guard: true, throwing: ["leaveA2"] });
    const m = mounted(app);
    expect(thrownBy(() => m._navigate("/b"))).toBe(NO_KEY.leaveA2);
    expect(ran).toEqual(["leaveA1", "leaveA2"]);
    expect(app.live?.route).toMatchObject({ path: "/a" });
    expect(root.textContent).toBe("page a");
    expect(dialogs()).toHaveLength(1);
    answer(dialogs()[0], "yes");
    expect(ran).toEqual(ALL);
    expect(root.textContent).toBe("page b");
  });

  it("stops the event's reducers at a navigation one of them made, though it threw", () => {
    const { app, ran } = routeApp({ redirect: true, throwing: ["enterB1"] });
    const m = mounted(app);
    expect(thrownBy(() => m._navigate("/b"))).toBe(NO_KEY.enterB1);
    expect(ran).toEqual(["leaveA1", "leaveA2", "enterB1", "enterC"]);
    expect(app.live?.route).toMatchObject({ path: "/c" });
    expect(root.textContent).toBe("page c");
  });

  it("makes a Back or Forward move whose reducers threw, then lets the throw out of popstate", () => {
    window.history.replaceState(null, "", "/a");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    const { app, ran } = routeApp({ throwing: ["enterB1"] });
    mounted(app, { router: "history" });
    scrolled.mockClear();
    window.history.pushState(null, "", "/b");
    // A listener's throw comes back out of happy-dom's `dispatchEvent`, as a browser reports it.
    const thrown = thrownBy(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(thrown).toBe(NO_KEY.enterB1);
    expect(ran).toEqual(ALL);
    expect(root.textContent).toBe("page b");
    expect(scrolled).toHaveBeenCalledWith(0, 0);
  });

  it("makes a move the navigate effect started, and that effect's result is the err its reducers threw", async () => {
    const errors = captureConsole("error");
    const { app, ran } = routeApp({ throwing: ["enterB1"] });
    const m = mounted(app);
    expect(thrownBy(() => m._dispatch("go", {}))).toBeUndefined();
    expect(ran).toEqual(ALL);
    expect(root.textContent).toBe("page b");
    await tick(0);
    expect(errors).toEqual([expect.stringContaining('effect "navigate" returned an error')]);
    expect(errors[0]).toContain("no key for enterB1");
  });
});

describe("runtime: an in-page move whose render's tile.mount reducer throws past its body", () => {
  let root: HTMLElement;
  let scrolled: ReturnType<typeof vi.spyOn>;
  let intoView: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    root = freshRoot();
    scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    intoView = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    // Where `/a` is left, so a return to it has a position to restore.
    vi.spyOn(window, "scrollY", "get").mockReturnValue(120);
    window.history.replaceState(null, "", "/a");
  });
  afterEach(() => {
    root.remove();
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  });

  type Section = "Top" | "Section";
  const NO_KEY: Record<Section, Error> = {
    Top: new Error("no key for Top"),
    Section: new Error("no key for Section"),
  };

  /**
   * One page, `/a`, that shows the `Top` tile with no hash and the `Section` tile (`id="sec"`) at
   * `#sec`, so a move between the two mounts the one it shows. Each tile's `tile.mount` reducer
   * records that it ran, and once `arm` names it, emits an effect whose key throws, so it throws
   * past its body. A click on `go` jumps to `#sec` through the `navigate` effect.
   */
  function sectionApp() {
    const ran: string[] = [];
    const armed = new Set<Section>();
    const onMount = (tile: Section): ReducerSpec =>
      lifecycleReducer(`tile.mount("${tile}")`, (s) => {
        ran.push(tile);
        return { slots: s, emits: armed.has(tile) ? [{ effect: "save", args: [tile] }] : [] };
      });
    const shown = (): TileNode => {
      const hash = (app.live?.route as ParsedRoute | undefined)?.hash;
      const tile: Section = hash?._tag === "Some" && hash._0 === "sec" ? "Section" : "Top";
      const id = tile === "Section" ? "sec" : "top";
      return { kind: "box", children: [{ kind: "text", text: tile }], props: { _tile: tile, id } };
    };
    const app: AppShape = bareApp({
      caps: ["nav.push", "nav.replace"],
      effects: { save: keylessEffect("save", (tile) => NO_KEY[tile as Section]) },
      reducers: [
        onMount("Top"),
        onMount("Section"),
        {
          name: "go",
          event: { kind: "ui", ev: "click" },
          apply: (s) => ({ slots: s, emits: [{ effect: "navigate", args: [{ path: "#sec" }] }] }),
        },
      ],
      routes: [{ pattern: "/a", tile: shown }],
    });
    return { app, ran, arm: (tile: Section) => armed.add(tile) };
  }

  function mounted(app: AppShape, options: MountOptions = {}): MountedApp {
    const handle = mount(app, root, { router: "history", ...options });
    onTestFinished(handle.dispose);
    return app as MountedApp;
  }

  /** The ids of the elements scrolled into view since the last `mockClear`. */
  const jumpedTo = (): string[] => (intoView.mock.contexts as Element[]).map((el) => el.id);

  /** A Back or Forward to `url`, as the history router hears it. */
  const popTo = (url: string) => (): unknown => {
    window.history.pushState(null, "", url);
    // A listener's throw comes back out of happy-dom's `dispatchEvent`, as a browser reports it.
    return window.dispatchEvent(new PopStateEvent("popstate"));
  };

  it.each([
    { move: "a link to #sec", options: {}, go: (m: MountedApp) => () => m._navigate("/a#sec") },
    {
      move: "a link to #sec, the host's episode logger throwing",
      options: {
        episodeLogger: throwingLogger("recordReducer", (name) => name === "r-tilemountSection"),
      },
      go: (m: MountedApp) => () => m._navigate("/a#sec"),
    },
    { move: "Forward to #sec, no position kept for it", options: {}, go: () => popTo("/a#sec") },
  ])("$move shows the section, scrolls it into view, then hands on what threw", ({
    options,
    go,
  }) => {
    const { app, ran, arm } = sectionApp();
    const m = mounted(app, options);
    const byLogger = "episodeLogger" in options;
    if (!byLogger) arm("Section");
    intoView.mockClear();
    const thrown = thrownBy(go(m));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(byLogger ? SINK_DOWN : NO_KEY.Section.message);
    expect(ran).toEqual(["Top", "Section"]);
    expect(root.textContent).toBe("Section");
    expect(jumpedTo()).toEqual(["sec"]);
  });

  it("hands on every throw of the jump as one AggregateError counting the move's throws", () => {
    const { app, arm } = sectionApp();
    const m = mounted(app, {
      episodeLogger: throwingLogger("recordReducer", (name) => name === "r-tilemountSection"),
    });
    arm("Section");
    intoView.mockClear();
    const thrown = thrownBy(() => m._navigate("/a#sec"));
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).message).toBe(
      `2 throws moving to /a#sec: ${SINK_DOWN}; no key for Section`,
    );
    expect(jumpedTo()).toEqual(["sec"]);
  });

  it("returns Back to where the page was left before the jump, though the render threw", () => {
    const { app, ran, arm } = sectionApp();
    const m = mounted(app);
    m._navigate("/a#sec");
    arm("Top");
    scrolled.mockClear();
    expect(thrownBy(popTo("/a"))).toBe(NO_KEY.Top);
    expect(ran).toEqual(["Top", "Section", "Top"]);
    expect(root.textContent).toBe("Top");
    expect(scrolled).toHaveBeenCalledWith(0, 120);
  });

  it("jumps for the navigate effect, and that effect's result is the err the render threw", async () => {
    const errors = captureConsole("error");
    const { app, arm } = sectionApp();
    const m = mounted(app);
    arm("Section");
    intoView.mockClear();
    expect(thrownBy(() => m._dispatch("go", {}))).toBeUndefined();
    expect(jumpedTo()).toEqual(["sec"]);
    await tick(0);
    expect(errors).toEqual([expect.stringContaining('effect "navigate" returned an error')]);
    expect(errors[0]).toContain("no key for Section");
  });
});
