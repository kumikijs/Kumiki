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

let root: HTMLElement;
beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  root.remove();
});

/**
 * Mount `app` under the memory router at `/a`, or under the router `options` names, torn down once
 * the test has finished.
 */
function mounted(app: AppShape, options: MountOptions = {}): MountedApp {
  const handle = mount(app, root, { router: "memory", initialPath: "/a", ...options });
  onTestFinished(handle.dispose);
  return app as MountedApp;
}

/** A Back or Forward to `url`, as the history router hears it. */
const popTo = (url: string) => (): unknown => {
  window.history.pushState(null, "", url);
  // Vitest turns off happy-dom's error capture, so a listener's throw comes back out of
  // `dispatchEvent`; a browser reports it to `window`'s `error` event instead.
  return window.dispatchEvent(new PopStateEvent("popstate"));
};

/** What the host's own `scrollTo` or `scrollIntoView` throws, in the rows where it throws. */
const SCROLL_FAILED = new Error("scroll failed");

describe("runtime: a route.enter or route.leave reducer that throws past its body", () => {
  let scrolled: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  });
  afterEach(() => {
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

  /** A logger that throws as it records `name`, as a host's sink that went offline would. */
  const throwsRecording = (name: Reducer): EpisodeLogger =>
    throwingLogger("recordReducer", (reducer) => reducer === name);

  it.each([
    {
      reducer: "enterB1",
      how: "as its emit is dispatched",
      throwing: ["enterB1"] as Reducer[],
      options: {},
      message: NO_KEY.enterB1.message,
    },
    {
      reducer: "enterB1",
      how: "as the host's episode logger records it",
      throwing: [],
      options: { episodeLogger: throwsRecording("enterB1") },
      message: SINK_DOWN,
    },
    {
      reducer: "leaveA1",
      how: "as its emit is dispatched",
      throwing: ["leaveA1"] as Reducer[],
      options: {},
      message: NO_KEY.leaveA1.message,
    },
    {
      reducer: "leaveA1",
      how: "as the host's episode logger records it",
      throwing: [],
      options: { episodeLogger: throwsRecording("leaveA1") },
      message: SINK_DOWN,
    },
  ])("$reducer throwing past its body $how leaves the event's other reducers to run, and the move is made", ({
    throwing,
    options,
    message,
  }) => {
    const { app, ran } = routeApp({ throwing });
    const m = mounted(app, options);
    scrolled.mockClear();
    const thrown = thrownBy(() => m._navigate("/b"));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(message);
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

  it("renders the route it entered though the scroll to the top threw too, and hands on both throws in the order they happened", () => {
    const { app, ran } = routeApp({ throwing: ["enterB1"] });
    const m = mounted(app);
    scrolled.mockImplementation(() => {
      throw SCROLL_FAILED;
    });
    const thrown = thrownBy(() => m._navigate("/b"));
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([NO_KEY.enterB1, SCROLL_FAILED]);
    expect((thrown as AggregateError).message).toBe(
      "2 throws moving to /b: no key for enterB1; scroll failed",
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
    {
      outcome: "yes" as const,
      how: "as its emit is dispatched",
      throwing: ["goOn"] as Reducer[],
      options: {},
      message: NO_KEY.goOn.message,
      path: "/b",
    },
    {
      outcome: "yes" as const,
      how: "as the host's episode logger records it",
      throwing: [],
      options: { episodeLogger: throwsRecording("goOn") },
      message: SINK_DOWN,
      path: "/b",
    },
    {
      outcome: "no" as const,
      how: "as its emit is dispatched",
      throwing: ["stay"] as Reducer[],
      options: {},
      message: NO_KEY.stay.message,
      path: "/a",
    },
    {
      outcome: "no" as const,
      how: "as the host's episode logger records it",
      throwing: [],
      options: { episodeLogger: throwsRecording("stay") },
      message: SINK_DOWN,
      path: "/a",
    },
  ])("settles a held move on $outcome though the answer's reducer throws past its body $how, then lets the throw out of the button's click", ({
    outcome,
    throwing,
    options,
    message,
    path,
  }) => {
    window.history.replaceState(null, "", "/a");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    const { app } = routeApp({ guard: true, throwing });
    const m = mounted(app, { router: "history", ...options });
    m._navigate("/b");
    expect(window.location.pathname).toBe("/b");
    expect(root.textContent).toBe("page a");
    const thrown = thrownBy(() => answer(dialogs()[0], outcome));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(message);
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
    expect(thrownBy(popTo("/b"))).toBe(NO_KEY.enterB1);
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

describe("runtime: an in-page move whose render's lifecycle reducers throw past their bodies", () => {
  let scrolled: ReturnType<typeof vi.spyOn>;
  let intoView: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    intoView = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    // Where `/a` is left, so a return to it has a position to restore.
    vi.spyOn(window, "scrollY", "get").mockReturnValue(120);
    window.history.replaceState(null, "", "/a");
  });
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  });

  type Hook = "Top" | "Section" | "Section unmounted";
  const NO_KEY: Record<Hook, Error> = {
    Top: new Error("no key for Top"),
    Section: new Error("no key for Section"),
    "Section unmounted": new Error("no key for Section unmounted"),
  };

  /**
   * One page, `/a`, that shows the `Top` tile with no hash and the `Section` tile (`id="sec"`) at
   * `#sec`, so a move between the two mounts the one it shows. Each tile's `tile.mount` reducer
   * records the tile's name as it runs, and `Section`'s `tile.unmount` reducer records
   * `Section unmounted`; once `arm` names one, it emits an effect whose key throws, so it throws
   * past its body. A click on `go` jumps to `#sec` through the `navigate` effect, one on
   * `replace` through `navigate-replace`, and one on `back` goes back through `navigate-back`.
   */
  function sectionApp() {
    const ran: string[] = [];
    const armed = new Set<Hook>();
    const on = (event: string, hook: Hook): ReducerSpec =>
      lifecycleReducer(event, (s) => {
        ran.push(hook);
        return { slots: s, emits: armed.has(hook) ? [{ effect: "save", args: [hook] }] : [] };
      });
    const click = (name: string, effect: string, args: unknown[]): ReducerSpec => ({
      name,
      event: { kind: "ui", ev: "click" },
      apply: (s) => ({ slots: s, emits: [{ effect, args }] }),
    });
    const shown = (): TileNode => {
      const hash = (app.live?.route as ParsedRoute | undefined)?.hash;
      const tile = hash?._tag === "Some" && hash._0 === "sec" ? "Section" : "Top";
      const id = tile === "Section" ? "sec" : "top";
      return { kind: "box", children: [{ kind: "text", text: tile }], props: { _tile: tile, id } };
    };
    const app: AppShape = bareApp({
      caps: ["nav.push", "nav.replace", "nav.back"],
      effects: { save: keylessEffect("save", (hook) => NO_KEY[hook as Hook]) },
      reducers: [
        on('tile.mount("Top")', "Top"),
        on('tile.mount("Section")', "Section"),
        on('tile.unmount("Section")', "Section unmounted"),
        click("go", "navigate", [{ path: "#sec" }]),
        click("replace", "navigate-replace", [{ path: "#sec" }]),
        click("back", "navigate-back", []),
      ],
      routes: [{ pattern: "/a", tile: shown }],
    });
    const arm = (...hooks: Hook[]): void => {
      for (const hook of hooks) armed.add(hook);
    };
    return { app, ran, arm };
  }

  /** A logger that throws as it records `Section`'s `tile.mount` reducer. */
  const throwsRecordingSection = (): EpisodeLogger =>
    throwingLogger("recordReducer", (name) => name === "r-tilemountSection");

  /** The ids of the elements scrolled into view since the last `mockClear`. */
  const jumpedTo = (): string[] => (intoView.mock.contexts as Element[]).map((el) => el.id);

  it.each([
    {
      move: "a navigation to #sec",
      options: {},
      armed: ["Section"] as Hook[],
      message: NO_KEY.Section.message,
      go: (m: MountedApp) => () => m._navigate("/a#sec"),
    },
    {
      move: "a navigation to #sec, the host's episode logger throwing",
      options: { episodeLogger: throwsRecordingSection() },
      armed: [],
      message: SINK_DOWN,
      go: (m: MountedApp) => () => m._navigate("/a#sec"),
    },
    {
      move: "Forward to #sec, no position kept for it",
      options: {},
      armed: ["Section"] as Hook[],
      message: NO_KEY.Section.message,
      go: () => popTo("/a#sec"),
    },
  ])("$move shows the section, scrolls it into view, then hands on what threw", ({
    options,
    armed,
    message,
    go,
  }) => {
    const { app, ran, arm } = sectionApp();
    const m = mounted(app, { router: "history", ...options });
    arm(...armed);
    intoView.mockClear();
    const thrown = thrownBy(go(m));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(message);
    expect(ran).toEqual(["Top", "Section"]);
    expect(root.textContent).toBe("Section");
    expect(jumpedTo()).toEqual(["sec"]);
  });

  it("hands on every throw of the jump as one AggregateError counting the move's throws", () => {
    const { app, arm } = sectionApp();
    const m = mounted(app, { router: "history", episodeLogger: throwsRecordingSection() });
    arm("Section");
    intoView.mockClear();
    const thrown = thrownBy(() => m._navigate("/a#sec"));
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).message).toBe(
      `2 throws moving to /a#sec: ${SINK_DOWN}; no key for Section`,
    );
    expect(jumpedTo()).toEqual(["sec"]);
  });

  it("shows the section though the scroll into view threw too, and hands on both throws in the order they happened", () => {
    const { app, arm } = sectionApp();
    const m = mounted(app, { router: "history" });
    arm("Section");
    intoView.mockImplementation(() => {
      throw SCROLL_FAILED;
    });
    const thrown = thrownBy(() => m._navigate("/a#sec"));
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([NO_KEY.Section, SCROLL_FAILED]);
    expect((thrown as AggregateError).message).toBe(
      "2 throws moving to /a#sec: no key for Section; scroll failed",
    );
    expect(root.textContent).toBe("Section");
  });

  it.each([
    { reducer: "the shown tile's tile.mount", armed: "Top" as Hook },
    { reducer: "the left tile's tile.unmount", armed: "Section unmounted" as Hook },
  ])("returns Back to where the page was left before the jump, though $reducer reducer threw", ({
    armed,
  }) => {
    const { app, ran, arm } = sectionApp();
    const m = mounted(app, { router: "history" });
    m._navigate("/a#sec");
    arm(armed);
    scrolled.mockClear();
    expect(thrownBy(popTo("/a"))).toBe(NO_KEY[armed]);
    expect(ran).toEqual(["Top", "Section", "Top", "Section unmounted"]);
    expect(root.textContent).toBe("Top");
    expect(scrolled).toHaveBeenCalledWith(0, 120);
  });

  it.each([
    { effect: "navigate", click: "go" },
    { effect: "navigate-replace", click: "replace" },
  ])("jumps for the $effect effect, and that effect's result is the err the render threw", async ({
    effect,
    click,
  }) => {
    const errors = captureConsole("error");
    const { app, arm } = sectionApp();
    const m = mounted(app, { router: "history" });
    arm("Section");
    intoView.mockClear();
    expect(thrownBy(() => m._dispatch(click, {}))).toBeUndefined();
    expect(jumpedTo()).toEqual(["sec"]);
    await tick(0);
    expect(errors).toEqual([expect.stringContaining(`effect "${effect}" returned an error`)]);
    expect(errors[0]).toContain("no key for Section");
  });

  it("names each throw of the jump in the err of the navigate effect that started it", async () => {
    const errors = captureConsole("error");
    const { app, arm } = sectionApp();
    const m = mounted(app, { router: "history", episodeLogger: throwsRecordingSection() });
    arm("Section");
    intoView.mockClear();
    expect(thrownBy(() => m._dispatch("go", {}))).toBeUndefined();
    expect(jumpedTo()).toEqual(["sec"]);
    await tick(0);
    expect(errors).toEqual([expect.stringContaining('effect "navigate" returned an error')]);
    expect(errors[0]).toContain(`2 throws moving to /a#sec: ${SINK_DOWN}; no key for Section`);
  });

  it("returns through navigate-back under the memory router, and that effect's err is what the render threw", async () => {
    const errors = captureConsole("error");
    const { app, ran, arm } = sectionApp();
    const m = mounted(app, { router: "memory" });
    m._navigate("/a#sec");
    arm("Top");
    scrolled.mockClear();
    expect(thrownBy(() => m._dispatch("back", {}))).toBeUndefined();
    expect(ran).toEqual(["Top", "Section", "Top", "Section unmounted"]);
    expect(root.textContent).toBe("Top");
    expect(scrolled).toHaveBeenCalledWith(0, 120);
    await tick(0);
    expect(errors).toEqual([expect.stringContaining('effect "navigate-back" returned an error')]);
    expect(errors[0]).toContain("no key for Top");
  });
});
