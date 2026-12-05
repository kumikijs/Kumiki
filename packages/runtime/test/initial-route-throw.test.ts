import type {
  AppShape,
  MountedApp,
  MountOptions,
  ParsedRoute,
  RoutingImpl,
} from "@kumikijs/runtime";
import { mount, routing } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { captureConsole, firstLine } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";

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

/**
 * `/old` redirects to `/home`; `/home` and `/404` render. Each `app.error` reducer's `$event` lands
 * in `reported` and its category in the `seen` slot, which the `/404` page shows; with `moveOn` the
 * reducer also moves the app to `/home`. `ran` records the `app.start` and `route.enter("/404")`
 * reducers.
 */
function routedApp(opts: { moveOn?: boolean } = {}): {
  app: AppShape;
  reported: unknown[];
  ran: string[];
} {
  const reported: unknown[] = [];
  const ran: string[] = [];
  const text = (t: string) => ({ kind: "text" as const, text: t });
  const app: AppShape = bareApp({
    caps: ["nav.replace"],
    slots: { seen: { value: "nothing" } },
    reducers: [
      lifecycleReducer("app.error", (_live, payload) => {
        reported.push(payload.$event);
        const seen = (payload.$event as { category: string }).category;
        const moveOn = { effect: "navigate-replace", args: [{ path: "/home" }] };
        return { slots: { seen }, emits: opts.moveOn ? [moveOn] : [] };
      }),
      lifecycleReducer("app.start", () => {
        ran.push("app.start");
        return { slots: {}, emits: [] };
      }),
      lifecycleReducer('route.enter("/404")', () => {
        ran.push("route.enter /404");
        return { slots: {}, emits: [] };
      }),
    ],
  });
  app.routes = [
    { pattern: "/old", redirectTo: "/home" },
    { pattern: "/home", tile: () => text("home") },
    { pattern: "/404", tile: () => text(`not found, saw ${String(app.live?.seen)}`) },
  ];
  return { app, reported, ran };
}

function mountAt(app: AppShape, options: MountOptions): MountedApp {
  const handle = mount(app, root, options);
  onTestFinished(handle.dispose);
  return app as MountedApp;
}

/** A routing module whose `parseLocation` throws `thrown` the first time only. */
function failingOnce(thrown: Error): RoutingImpl {
  let calls = 0;
  return {
    ...routing,
    parseLocation: (routes, loc): ParsedRoute => {
      if (calls++ === 0) throw thrown;
      return routing.parseLocation(routes, loc);
    },
  };
}

/** A routing module whose `stage` throws `thrown`. */
function breaking(stage: "findRedirect" | "parseLocation", thrown: Error): RoutingImpl {
  return {
    ...routing,
    [stage]: () => {
      throw thrown;
    },
  };
}

describe("runtime: a throw while resolving the route the app mounts at", () => {
  it("shows the /404 page and tells app.error when the history router cannot write the redirect", () => {
    window.history.replaceState(null, "", "/old");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    // A sandboxed frame's opaque origin makes the browser refuse every `replaceState`.
    const refused = new DOMException("The history refused /home", "SecurityError");
    vi.spyOn(window.history, "replaceState").mockImplementationOnce(() => {
      throw refused;
    });
    const { app, reported } = routedApp();
    expect(() => mountAt(app, {})).not.toThrow();
    expect(root.textContent).toBe("not found, saw route");
    expect(app.live?.route).toMatchObject({ path: "/old", pattern: "/404" });
    expect(reported).toEqual([
      expect.objectContaining({
        message: "The history refused /home",
        category: "route",
        location: 'route "/old"',
      }),
    ]);
    expect(errors.map(firstLine)).toEqual([
      '[kumiki] error in route "/old": The history refused /home',
    ]);
  });

  it.each([
    "findRedirect",
    "parseLocation",
  ] as const)("shows the /404 page and tells app.error when the routing module's %s throws", (stage) => {
    const thrown = new Error(`${stage} broke`);
    const { app, reported } = routedApp();
    mountAt(app, { router: "memory", initialPath: "/home", routing: breaking(stage, thrown) });
    expect(root.textContent).toBe("not found, saw route");
    expect(app.live?.route).toMatchObject({ path: "/home", pattern: "/404" });
    expect(reported).toEqual([
      {
        message: `${stage} broke`,
        location: 'route "/home"',
        category: "route",
        cause: { _tag: "None" },
        "episode-id": { _tag: "None" },
      },
    ]);
    expect(errors.map(firstLine)).toEqual([`[kumiki] error in route "/home": ${stage} broke`]);
  });

  it("goes on mounting from the /404 page, and the router still follows each move", () => {
    const { app, ran } = routedApp();
    const once = failingOnce(new Error("parseLocation broke"));
    const mounted = mountAt(app, { router: "memory", initialPath: "/home", routing: once });
    expect(ran).toEqual(["app.start", "route.enter /404"]);
    mounted._navigate("/home");
    expect(root.textContent).toBe("home");
  });

  it("lets an app.error reducer move the app on from the /404 page", () => {
    const { app } = routedApp({ moveOn: true });
    const once = failingOnce(new Error("parseLocation broke"));
    mountAt(app, { router: "memory", initialPath: "/home", routing: once });
    expect(root.textContent).toBe("home");
    expect(app.live?.route).toMatchObject({ path: "/home", pattern: "/home" });
  });

  it("reports nothing and renders the route when resolving it does not throw", () => {
    const { app, reported } = routedApp();
    mountAt(app, { router: "memory", initialPath: "/home" });
    expect(root.textContent).toBe("home");
    expect(reported).toEqual([]);
    expect(errors).toEqual([]);
  });
});
