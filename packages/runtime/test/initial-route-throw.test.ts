import type { AppShape, MountedApp, ParsedRoute, RoutingImpl } from "@kumikijs/runtime";
import { createEpisodeLogger, emptyRoute, routing } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer } from "./helpers/app.ts";
import { captureConsole, firstLine } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountRouted, popTo } from "./helpers/routing.ts";
import { tick } from "./helpers/time.ts";

let root: HTMLElement;
let errors: string[];
beforeEach(() => {
  root = freshRoot();
  errors = captureConsole("error");
});
afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

const NONE = { _tag: "None" };

/** The history router's location, put back once the test has finished. */
function historyAt(url: string): void {
  window.history.replaceState(null, "", url);
  onTestFinished(() => window.history.replaceState(null, "", "/"));
}

/**
 * `/old` redirects to `/home`; `/home` and `/404` render, and `/zz` matches no route. `ran` records
 * each lifecycle step: the `app.init` request, `app.start`, `app.error`, and `route.enter` /
 * `route.leave` of `/404` and `/home`. Each `app.error` reducer's `$event` lands in `reported`, the
 * page on screen as it runs in `pages`, and its category in the `seen` slot, which the `/404` page
 * shows; with `moveOn` the reducer also moves the app to `/home`. With `quiet` it has no other
 * reducer, so none renders the page before the mount does.
 */
function routedApp(opts: { moveOn?: boolean; quiet?: boolean } = {}): {
  app: AppShape;
  reported: unknown[];
  ran: string[];
  pages: string[];
} {
  const reported: unknown[] = [];
  const ran: string[] = [];
  const pages: string[] = [];
  const text = (t: string) => ({ kind: "text" as const, text: t });
  const recorded = (name: string) =>
    lifecycleReducer(name, () => {
      ran.push(name);
      return { slots: {}, emits: [] };
    });
  const app: AppShape = bareApp({
    caps: ["nav.replace"],
    slots: { seen: { value: "nothing" } },
    effects: {
      load: {
        name: "load",
        cap: "",
        invoke: async () => {
          ran.push("app.init");
          return { kind: "ok", value: null };
        },
      },
    },
    init: [{ effect: "load", args: [] }],
    reducers: [
      lifecycleReducer("app.error", (_live, payload) => {
        ran.push("app.error");
        reported.push(payload.$event);
        pages.push(root.textContent ?? "");
        const seen = (payload.$event as { category: string }).category;
        const moveOn = { effect: "navigate-replace", args: [{ path: "/home" }] };
        return { slots: { seen }, emits: opts.moveOn ? [moveOn] : [] };
      }),
      ...(opts.quiet
        ? []
        : [
            recorded("app.start"),
            recorded('route.enter("/404")'),
            recorded('route.leave("/404")'),
            recorded('route.enter("/home")'),
          ]),
    ],
  });
  app.routes = [
    { pattern: "/old", redirectTo: "/home" },
    { pattern: "/home", tile: () => text("home") },
    { pattern: "/404", tile: () => text(`not found, saw ${String(app.live?.seen)}`) },
  ];
  return { app, reported, ran, pages };
}

/** The route the app shows. */
const shown = (app: AppShape): ParsedRoute => app.live?.route as ParsedRoute;

/**
 * A routing module whose `stage` throws `thrown` on its first `times` calls, and on every call
 * unless `times` is given. `read` is its router's.
 */
function failing(
  stage: "read" | "findRedirect" | "parseLocation",
  thrown: Error,
  times = Number.POSITIVE_INFINITY,
): RoutingImpl {
  let calls = 0;
  const check = (): void => {
    if (calls++ < times) throw thrown;
  };
  switch (stage) {
    case "read":
      return {
        ...routing,
        createRouter: (mode, initialPath) => {
          const router = routing.createRouter(mode, initialPath);
          return {
            ...router,
            read: () => {
              check();
              return router.read();
            },
          };
        },
      };
    case "findRedirect":
      return {
        ...routing,
        findRedirect: (routes, loc) => {
          check();
          return routing.findRedirect(routes, loc);
        },
      };
    case "parseLocation":
      return {
        ...routing,
        parseLocation: (routes, loc) => {
          check();
          return routing.parseLocation(routes, loc);
        },
      };
  }
}

describe("runtime: a throw while resolving the route the app mounts at", () => {
  it("shows the /404 page and tells app.error when the history router can write no redirect", async () => {
    historyAt("/old");
    // A sandboxed frame's opaque origin makes the browser refuse every write to `history`, so the
    // `navigate-replace` the `app.error` reducer emits is refused as well.
    const refuse = (): never => {
      throw new DOMException("The history refused the write", "SecurityError");
    };
    vi.spyOn(window.history, "replaceState").mockImplementation(refuse);
    vi.spyOn(window.history, "pushState").mockImplementation(refuse);
    const { app, reported, pages } = routedApp({ moveOn: true });
    expect(() => mountRouted(app, root, { router: "history" })).not.toThrow();
    await tick(0);
    expect(pages).toEqual(["not found, saw nothing"]);
    // The app moves on, and the page's URL is the one thing that does not.
    expect(root.textContent).toBe("home");
    expect(shown(app)).toMatchObject({ path: "/home", pattern: "/home" });
    expect(location.pathname).toBe("/old");
    expect(reported).toEqual([
      expect.objectContaining({
        message: "The history refused the write",
        category: "route",
        location: 'route "/old"',
      }),
    ]);
    expect(errors.map(firstLine)).toEqual([
      '[kumiki] error in route "/old": The history refused the write',
      // The move the `app.error` reducer emitted, refused as well.
      '[kumiki] effect "navigate-replace" returned an error with no .err reducer: SecurityError: The history refused the write',
    ]);
  });

  it.each([
    { stage: "findRedirect", at: "/old", path: "/old" },
    { stage: "parseLocation", at: "/home", path: "/home" },
    // The redirect was written before the match threw, so the route is at the path it landed on.
    { stage: "parseLocation", at: "/old", path: "/home" },
  ] as const)("shows the /404 page at $path and tells app.error when $stage throws at $at", ({
    stage,
    at,
    path,
  }) => {
    const { app, reported } = routedApp();
    mountRouted(app, root, {
      initialPath: at,
      routing: failing(stage, new Error(`${stage} broke`)),
    });
    expect(root.textContent).toBe("not found, saw route");
    expect(shown(app)).toEqual({ ...emptyRoute(), path, pattern: "/404" });
    expect(reported).toEqual([
      {
        message: `${stage} broke`,
        location: `route "${path}"`,
        category: "route",
        cause: NONE,
        "episode-id": NONE,
      },
    ]);
    expect(errors.map(firstLine)).toEqual([`[kumiki] error in route "${path}": ${stage} broke`]);
  });

  it("shows the /404 page at / and names no location when reading the location throws", () => {
    const { app, reported } = routedApp();
    mountRouted(app, root, {
      initialPath: "/home",
      routing: failing("read", new Error("broke"), 1),
    });
    expect(shown(app)).toEqual({ ...emptyRoute(), pattern: "/404" });
    expect(reported).toEqual([expect.objectContaining({ location: "route", category: "route" })]);
    expect(errors.map(firstLine)).toEqual(["[kumiki] error in route: broke"]);
  });

  it("keeps the query and hash of the location it read in the /404 route", () => {
    const { app, reported } = routedApp();
    const options = {
      initialPath: "/old?tab=1#x",
      routing: failing("findRedirect", new Error("x")),
    };
    mountRouted(app, root, options);
    expect(shown(app)).toEqual({
      path: "/old",
      pattern: "/404",
      params: {},
      query: { tab: "1" },
      "query-all": { tab: ["1"] },
      hash: { _tag: "Some", _0: "x" },
    });
    expect(routing.href(shown(app))).toBe("/old?tab=1#x");
    expect(reported).toEqual([expect.objectContaining({ location: 'route "/old?tab=1#x"' })]);
  });

  it.each([
    { stage: "findRedirect", at: "/old" },
    // The `/404` page is at the path the `app.error` reducer moves the app to.
    { stage: "parseLocation", at: "/home" },
  ] as const)("starts the app on the /404 page at $at before app.error moves it on", ({
    stage,
    at,
  }) => {
    const { app, ran } = routedApp({ moveOn: true });
    mountRouted(app, root, { initialPath: at, routing: failing(stage, new Error("broke"), 1) });
    expect(ran).toEqual([
      "app.init",
      "app.start",
      'route.enter("/404")',
      "app.error",
      'route.leave("/404")',
      'route.enter("/home")',
    ]);
    expect(root.textContent).toBe("home");
    expect(shown(app)).toMatchObject({ path: "/home", pattern: "/home" });
  });

  it("reports once the /404 page is on screen", () => {
    const { app, pages } = routedApp({ quiet: true });
    const broke = failing("parseLocation", new Error("broke"));
    mountRouted(app, root, { initialPath: "/home", routing: broke });
    expect(pages).toEqual(["not found, saw nothing"]);
  });

  it("follows a Back or Forward the history router hears after the failed start", () => {
    historyAt("/old");
    const { app, ran } = routedApp();
    mountRouted(app, root, {
      router: "history",
      routing: failing("findRedirect", new Error("broke"), 1),
    });
    popTo("/home")();
    expect(root.textContent).toBe("home");
    expect(ran.slice(-2)).toEqual(['route.leave("/404")', 'route.enter("/home")']);
  });

  it("moves within the /404 page on a Back or Forward to another fragment of its URL", () => {
    historyAt("/zz?tab=1#x");
    const { app, ran } = routedApp();
    mountRouted(app, root, {
      router: "history",
      routing: failing("parseLocation", new Error("broke"), 1),
    });
    popTo("/zz?tab=1#y")();
    expect(ran.filter((r) => r.startsWith("route."))).toEqual(['route.enter("/404")']);
    expect(shown(app)).toMatchObject({ path: "/zz", pattern: "/404", hash: { _0: "y" } });
  });

  it.each([
    ["a Back or Forward", () => popTo("/home?tab=1#y")()],
    ["a navigation", (app: MountedApp) => app._navigate("/home?tab=1#y")],
  ])("leaves the /404 page for the route its URL now resolves to on %s to another fragment", (_, move) => {
    historyAt("/home?tab=1#x");
    const { app, ran } = routedApp();
    const mounted = mountRouted(app, root, {
      router: "history",
      routing: failing("parseLocation", new Error("broke"), 1),
    });
    move(mounted);
    expect(root.textContent).toBe("home");
    expect(ran.filter((r) => r.startsWith("route."))).toEqual([
      'route.enter("/404")',
      'route.leave("/404")',
      'route.enter("/home")',
    ]);
  });

  it("only logs what threw when the mount throws before the app is on the /404 page", () => {
    const { app, reported } = routedApp();
    // An `app.start` reducer that throws past its body, in the dispatch of what it emitted.
    app.effects.save = keylessEffect("save", () => new Error("no key"));
    app.reducers.push(
      lifecycleReducer("app.start", () => ({ slots: {}, emits: [{ effect: "save", args: [] }] })),
    );
    const broke = failing("parseLocation", new Error("broke"));
    expect(() => mountRouted(app, root, { initialPath: "/home", routing: broke })).toThrow(
      "no key",
    );
    expect(reported).toEqual([]);
    expect(errors.map(firstLine)).toEqual(['[kumiki] error in route "/home": broke']);
  });

  it("records no panic step, since no episode is open when the mount reports it", () => {
    const episodeLogger = createEpisodeLogger();
    const { app, reported } = routedApp();
    const broke = failing("parseLocation", new Error("broke"));
    mountRouted(app, root, { initialPath: "/home", routing: broke, episodeLogger });
    const steps = episodeLogger.list().flatMap((episode) => episode.steps);
    expect(steps.filter((step) => step.kind === "panic")).toEqual([]);
    expect(reported).toEqual([expect.objectContaining({ "episode-id": NONE })]);
  });

  it("reports nothing and renders the route when resolving it does not throw", () => {
    const { app, reported } = routedApp();
    mountRouted(app, root, { initialPath: "/home" });
    expect(root.textContent).toBe("home");
    expect(reported).toEqual([]);
    expect(errors).toEqual([]);
  });
});
