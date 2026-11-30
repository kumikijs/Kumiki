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

  type Reducer = "leaveA1" | "leaveA2" | "enterB1" | "enterB2" | "goOn" | "stay";
  const NO_KEY: Record<Reducer, Error> = {
    leaveA1: new Error("no key for leaveA1"),
    leaveA2: new Error("no key for leaveA2"),
    enterB1: new Error("no key for enterB1"),
    enterB2: new Error("no key for enterB2"),
    goOn: new Error("no key for goOn"),
    stay: new Error("no key for stay"),
  };
  const ALL: Reducer[] = ["leaveA1", "leaveA2", "enterB1", "enterB2"];

  /**
   * Three pages, `/a`, `/b` and `/c`. Leaving `/a` runs `leaveA1` and `leaveA2`, entering `/b`
   * runs `enterB1` and `enterB2`, and entering `/c` runs `enterC`. Each records that it ran. Those
   * in `throwing` emit an effect whose key throws, so they throw past their bodies. With `guard`,
   * `leaveA1` asks before the move, and Yes runs `goOn` and No runs `stay`, which record nothing
   * but throw too when in `throwing`. With `redirect`, `enterB1` sends the app on to `/c`; with
   * `leaveRedirect`, `leaveA1` does the first time it runs. A click on `go` moves to `/b` through
   * the `navigate` effect, and one on `back` goes back through `navigate-back`.
   */
  function routeApp(
    opts: {
      throwing?: Reducer[];
      guard?: boolean;
      redirect?: boolean;
      leaveRedirect?: boolean;
    } = {},
  ) {
    const ran: string[] = [];
    const throwing = new Set<string>(opts.throwing ?? []);
    let redirectedOnLeave = false;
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
    const answered = (name: Reducer): ReducerSpec => ({
      name,
      event: { kind: "ui", ev: "click" },
      apply: (s) => ({
        slots: s,
        emits: throwing.has(name) ? [{ effect: "save", args: [name] }] : [],
      }),
    });
    const page = (text: string) => (): TileNode => ({ kind: "text", text });
    const app: AppShape = bareApp({
      caps: ["nav.push", "nav.replace", "nav.back", "notification.show"],
      effects: { save: keylessEffect("save", (name) => NO_KEY[name as Reducer]) },
      reducers: [
        on("leaveA1", 'route.leave("/a")', () => {
          if (opts.leaveRedirect && !redirectedOnLeave) {
            redirectedOnLeave = true;
            return [{ effect: "navigate-replace", args: [{ path: "/c" }] }];
          }
          return opts.guard
            ? [
                {
                  effect: "confirm",
                  args: [{ title: "Leave?", message: "", onYes: "goOn", onNo: "stay" }],
                },
              ]
            : [];
        }),
        on("leaveA2", 'route.leave("/a")'),
        on("enterB1", 'route.enter("/b")', () =>
          opts.redirect ? [{ effect: "navigate-replace", args: [{ path: "/c" }] }] : [],
        ),
        on("enterB2", 'route.enter("/b")'),
        on("enterC", 'route.enter("/c")'),
        answered("goOn"),
        answered("stay"),
        {
          name: "go",
          event: { kind: "ui", ev: "click" },
          apply: (s) => ({ slots: s, emits: [{ effect: "navigate", args: [{ path: "/b" }] }] }),
        },
        {
          name: "back",
          event: { kind: "ui", ev: "click" },
          apply: (s) => ({ slots: s, emits: [{ effect: "navigate-back", args: [] }] }),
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
    { reducer: "enterB1" as const, byLogger: false },
    { reducer: "enterB1" as const, byLogger: true },
    { reducer: "leaveA1" as const, byLogger: false },
    { reducer: "leaveA1" as const, byLogger: true },
  ])("$reducer throwing past its body (by the host's episode logger: $byLogger) leaves the event's other reducers to run, and the move is made", ({
    reducer,
    byLogger,
  }) => {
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

  it.each([
    { throwing: ["leaveA1", "enterB2"] as Reducer[] },
    { throwing: ["enterB1", "enterB2"] as Reducer[] },
  ])("hands on every throw of the move as one AggregateError, in the order the reducers ran: $throwing", ({
    throwing,
  }) => {
    const { app, ran } = routeApp({ throwing });
    const m = mounted(app);
    const thrown = thrownBy(() => m._navigate("/b"));
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual(throwing.map((r) => NO_KEY[r]));
    expect((thrown as AggregateError).message).toBe(
      `2 throws moving to /b: no key for ${throwing[0]}; no key for ${throwing[1]}`,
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

  it("still holds a move a guard asked about when another route.leave reducer throws, and its Yes hands on what route.enter threw", () => {
    const { app, ran } = routeApp({ guard: true, throwing: ["leaveA2", "enterB1"] });
    const m = mounted(app);
    expect(thrownBy(() => m._navigate("/b"))).toBe(NO_KEY.leaveA2);
    expect(ran).toEqual(["leaveA1", "leaveA2"]);
    expect(app.live?.route).toMatchObject({ path: "/a" });
    expect(root.textContent).toBe("page a");
    expect(dialogs()).toHaveLength(1);
    expect(thrownBy(() => answer(dialogs()[0], "yes"))).toBe(NO_KEY.enterB1);
    expect(ran).toEqual(ALL);
    expect(root.textContent).toBe("page b");
    expect(dialogs()).toEqual([]);
  });

  it.each([
    { outcome: "yes" as const, byLogger: false, path: "/b" },
    { outcome: "yes" as const, byLogger: true, path: "/b" },
    { outcome: "no" as const, byLogger: false, path: "/a" },
    { outcome: "no" as const, byLogger: true, path: "/a" },
  ])("settles a held move on $outcome though the answer's reducer throws past its body (by the host's episode logger: $byLogger), then lets the throw out of the button's click", ({
    outcome,
    byLogger,
    path,
  }) => {
    window.history.replaceState(null, "", "/a");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    const reducer: Reducer = outcome === "yes" ? "goOn" : "stay";
    const { app } = routeApp({ guard: true, throwing: byLogger ? [] : [reducer] });
    const m = mounted(app, {
      router: "history",
      ...(byLogger && { episodeLogger: throwsRecording(reducer) }),
    });
    m._navigate("/b");
    expect(window.location.pathname).toBe("/b");
    expect(root.textContent).toBe("page a");
    const thrown = thrownBy(() => answer(dialogs()[0], outcome));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(byLogger ? SINK_DOWN : NO_KEY[reducer].message);
    expect(window.location.pathname).toBe(path);
    expect(app.live?.route).toMatchObject({ path });
    expect(root.textContent).toBe(`page ${path.slice(1)}`);
    expect(dialogs()).toEqual([]);
  });

  it("hands on what the answer's reducer threw and what the move it made threw together, the answer's first", () => {
    const { app, ran } = routeApp({ guard: true, throwing: ["goOn", "enterB1"] });
    const m = mounted(app);
    m._navigate("/b");
    const thrown = thrownBy(() => answer(dialogs()[0], "yes"));
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([NO_KEY.goOn, NO_KEY.enterB1]);
    expect((thrown as AggregateError).message).toBe(
      "2 throws answering Yes: no key for goOn; no key for enterB1",
    );
    expect(ran).toEqual(ALL);
    expect(root.textContent).toBe("page b");
  });

  it("holds the move a guard's confirm asked about when the logger throws as it starts, though no dialog opens", () => {
    const errors = captureConsole("error");
    const { app, ran } = routeApp({ guard: true });
    const m = mounted(app, {
      episodeLogger: throwingLogger("recordEffectStart", (name) => name === "confirm"),
    });
    expect(thrownBy(() => m._navigate("/b"))).toBeUndefined();
    expect(ran).toEqual(["leaveA1", "leaveA2"]);
    expect(app.live?.route).toMatchObject({ path: "/a" });
    expect(root.textContent).toBe("page a");
    expect(dialogs()).toEqual([]);
    expect(errors).toEqual([expect.stringContaining(SINK_DOWN)]);
  });

  it("hands on a route.leave reducer's throw though its own navigation overtook the move", async () => {
    const errors = captureConsole("error");
    const { app, ran } = routeApp({ leaveRedirect: true, throwing: ["leaveA1"] });
    const m = mounted(app);
    expect(thrownBy(() => m._navigate("/b"))).toBe(NO_KEY.leaveA1);
    expect(ran).toEqual(["leaveA1", "leaveA1", "leaveA2", "enterC"]);
    expect(app.live?.route).toMatchObject({ path: "/c" });
    expect(root.textContent).toBe("page c");
    // The move to `/c` left `/a` too, and what `leaveA1` threw then is that effect's err.
    await tick(0);
    expect(errors).toEqual([
      expect.stringContaining('effect "navigate-replace" returned an error'),
    ]);
    expect(errors[0]).toContain("no key for leaveA1");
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
    // Vitest turns off happy-dom's error capture, so a listener's throw comes back out of
    // `dispatchEvent`; a browser reports it to `window`'s `error` event instead.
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

  it("hands a held move's route.leave throw to the navigate effect that started it, and its route.enter throw to the Yes that made it", async () => {
    const errors = captureConsole("error");
    const { app, ran } = routeApp({ guard: true, throwing: ["leaveA2", "enterB1"] });
    const m = mounted(app);
    expect(thrownBy(() => m._dispatch("go", {}))).toBeUndefined();
    expect(thrownBy(() => answer(dialogs()[0], "yes"))).toBe(NO_KEY.enterB1);
    expect(ran).toEqual(ALL);
    expect(root.textContent).toBe("page b");
    await tick(0);
    expect(errors).toEqual([expect.stringContaining('effect "navigate" returned an error')]);
    expect(errors[0]).toContain("no key for leaveA2");
    expect(errors[0]).not.toContain("enterB1");
  });

  it("makes a move navigate-back started under the memory router, and that effect's err names each throw", async () => {
    const errors = captureConsole("error");
    const { app, ran } = routeApp({ throwing: ["leaveA1", "leaveA2"] });
    const m = mounted(app, { initialPath: "/c" });
    m._navigate("/a");
    expect(thrownBy(() => m._dispatch("back", {}))).toBeUndefined();
    expect(ran).toEqual(["enterC", "leaveA1", "leaveA2", "enterC"]);
    expect(app.live?.route).toMatchObject({ path: "/c" });
    expect(root.textContent).toBe("page c");
    await tick(0);
    expect(errors).toEqual([expect.stringContaining('effect "navigate-back" returned an error')]);
    expect(errors[0]).toContain("2 throws moving to /c: no key for leaveA1; no key for leaveA2");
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
   * past its body. A click on `go` jumps to `#sec` through the `navigate` effect, and one on `back`
   * goes back through `navigate-back`.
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
      caps: ["nav.push", "nav.replace", "nav.back"],
      effects: { save: keylessEffect("save", (tile) => NO_KEY[tile as Section]) },
      reducers: [
        onMount("Top"),
        onMount("Section"),
        {
          name: "go",
          event: { kind: "ui", ev: "click" },
          apply: (s) => ({ slots: s, emits: [{ effect: "navigate", args: [{ path: "#sec" }] }] }),
        },
        {
          name: "back",
          event: { kind: "ui", ev: "click" },
          apply: (s) => ({ slots: s, emits: [{ effect: "navigate-back", args: [] }] }),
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
    // Vitest turns off happy-dom's error capture, so a listener's throw comes back out of
    // `dispatchEvent`; a browser reports it to `window`'s `error` event instead.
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

  it("returns through navigate-back under the memory router, and that effect's err is what the render threw", async () => {
    const errors = captureConsole("error");
    const { app, ran, arm } = sectionApp();
    const m = mounted(app, { router: "memory", initialPath: "/a" });
    m._navigate("/a#sec");
    arm("Top");
    scrolled.mockClear();
    expect(thrownBy(() => m._dispatch("back", {}))).toBeUndefined();
    expect(ran).toEqual(["Top", "Section", "Top"]);
    expect(root.textContent).toBe("Top");
    expect(scrolled).toHaveBeenCalledWith(0, 120);
    await tick(0);
    expect(errors).toEqual([expect.stringContaining('effect "navigate-back" returned an error')]);
    expect(errors[0]).toContain("no key for Top");
  });
});
