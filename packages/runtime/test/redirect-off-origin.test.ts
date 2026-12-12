import type { AppShape } from "@kumikijs/runtime";
import { renderToString, routing } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { splitPath } from "../src/router.ts";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountRouted, popTo } from "./helpers/routing.ts";

type Routes = NonNullable<AppShape["routes"]>;

const page = (text: string) => () => ({ kind: "text" as const, text, props: {} });

const report = (chain: string): string =>
  `[kumiki] redirect to another origin: ${chain} — stopped, no redirect applied`;

/**
 * A route table the compiler would refuse, as the runtime API can still be handed one: `/` and
 * `/away` redirect to `target`, `/b` reaches it through `/away`, and `/s/away` does from a
 * `sub-routes` map.
 */
function routesTo(target: string): Routes {
  return [
    { pattern: "/", redirectTo: target },
    { pattern: "/away", redirectTo: target },
    { pattern: "/b", redirectTo: "/away" },
    { pattern: "/home", tile: page("home") },
    {
      pattern: "/s/*",
      tile: page("section"),
      subRoutes: [
        { pattern: "/s/away", redirectTo: target },
        { pattern: "/s", tile: page("section home") },
      ],
    },
    { pattern: "/404", tile: page("not found") },
  ];
}

const appOf = (routes: Routes): AppShape => bareApp({ slots: { route: { value: null } }, routes });

const appTo = (target: string): AppShape => appOf(routesTo(target));

const TARGETS = [
  "https://example.com/away",
  "//cdn.example.com/a",
  "mailto:me@example.com",
  // A scheme names an origin whatever the app is served on, `http:` included.
  "http:b",
  "HTTP:/x",
  "http:x",
  " http:b",
  "ht\ttp:b",
  // A host the URL parser cannot read names one too.
  "http://[",
  "//",
  "//[",
  "//a:99999",
  "//exa mple.com",
];

/** The origin the tests run on, which a path of this app stays on. */
const ORIGIN = window.location.origin;

/** Put the history router at `path`, and back at `/` once the test has finished. */
function at(path: string): void {
  window.history.replaceState(null, "", path);
  onTestFinished(() => window.history.replaceState(null, "", "/"));
}

let root: HTMLElement;
beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  root.remove();
  vi.restoreAllMocks();
});

describe("a redirect whose target names another origin", () => {
  it.each(TARGETS)("to %s is stopped and reported, and applies no redirect", (target) => {
    const errors = captureConsole();
    expect(routing.findRedirect(routesTo(target), splitPath("/"))).toBeNull();
    expect(errors).toEqual([report(`/ ->> ${target}`)]);
  });

  it("stops the chain that reaches it, applying none of it", () => {
    const errors = captureConsole();
    const target = "https://example.com/away";
    expect(routing.findRedirect(routesTo(target), splitPath("/b"))).toBeNull();
    expect(errors).toEqual([report(`/b ->> /away ->> ${target}`)]);
  });

  it("is stopped the same way in a sub-routes map", () => {
    const errors = captureConsole();
    const target = "https://example.com/away";
    expect(routing.findRedirect(routesTo(target), splitPath("/s/away"))).toBeNull();
    expect(errors).toEqual([report(`/s/away ->> ${target}`)]);
  });

  it("leaves a redirect to a path of this origin to land", () => {
    const errors = captureConsole();
    expect(routing.findRedirect(routesTo("/home"), splitPath("/b"))).toBe("/home");
    expect(errors).toEqual([]);
  });
});

describe("an app whose route table redirects to another origin", () => {
  it.each(TARGETS)("mounts under the history router at / with %s, on the /404 tile", (target) => {
    const errors = captureConsole();
    at("/");
    mountRouted(appTo(target), root, { router: "history" });
    expect(root.textContent).toBe("not found");
    expect(window.location.pathname).toBe("/");
    expect(errors).toEqual([report(`/ ->> ${target}`)]);
  });

  it.each(
    TARGETS,
  )("mounts under the memory router at /away with %s, on the /404 tile", (target) => {
    const errors = captureConsole();
    const app = appTo(target);
    mountRouted(app, root, { initialPath: "/away" });
    expect(root.textContent).toBe("not found");
    expect((app.live?.route as { path: string }).path).toBe("/away");
    expect(errors).toEqual([report(`/away ->> ${target}`)]);
  });

  it.each(
    TARGETS,
  )("stays at /away on the /404 tile when Back or Forward moves there, with %s", (target) => {
    at("/home");
    mountRouted(appTo(target), root, { router: "history" });
    expect(root.textContent).toBe("home");
    const errors = captureConsole();
    popTo("/away")();
    expect(root.textContent).toBe("not found");
    expect(window.location.pathname).toBe("/away");
    expect(errors).toEqual([report(`/away ->> ${target}`)]);
  });

  it.each([
    ["with the routing module", { routing }],
    ["without it", {}],
  ])("is served at the path asked for by renderToString %s", async (_how, options) => {
    const errors = captureConsole();
    const target = "https://example.com/away";
    const out = await renderToString(appTo(target), { route: "/away", ...options });
    expect(out.snapshot.route).toBe("/away");
    expect(errors).toEqual([report(`/away ->> ${target}`)]);
  });
});

describe("a target that takes its origin from what its source bound", () => {
  /** `"/go/:x" ->> ":x"` and `"/go/*" ->> "*"`, which check accepts. */
  const relayed: Routes = [
    { pattern: "/go/:x", redirectTo: ":x" },
    { pattern: "/go/*", redirectTo: "*" },
    { pattern: "/home", tile: page("home") },
    { pattern: "/404", tile: page("not found") },
  ];

  it.each([
    ["/go/mailto:me@example.com", "mailto:me@example.com"],
    ["/go/https:/evil.com", "https:/evil.com"],
    ["/go/http:evil.com", "http:evil.com"],
  ])("stops %s, which the URL sends to %s", (path, target) => {
    const errors = captureConsole();
    expect(routing.findRedirect(relayed, splitPath(path))).toBeNull();
    expect(errors).toEqual([report(`${path} ->> ${target}`)]);
  });

  it("stays on the /404 tile at that path when Back or Forward moves there", () => {
    at("/home");
    const app = appOf(relayed);
    mountRouted(app, root, { router: "history" });
    const errors = captureConsole();
    popTo("/go/mailto:me@example.com")();
    expect(root.textContent).toBe("not found");
    expect(window.location.pathname).toBe("/go/mailto:me@example.com");
    expect(errors).toEqual([report("/go/mailto:me@example.com ->> mailto:me@example.com")]);
  });
});

describe("a target that resolves against its source to a path beginning //", () => {
  /** `source` redirects to `target`, which resolves to the path `//evil.com` of this app. */
  const routesFrom = (source: string, target: string): Routes => [
    { pattern: source, redirectTo: target },
    { pattern: "/home", tile: page("home") },
    { pattern: "/evil.com", tile: page("a path of this app") },
    { pattern: "/404", tile: page("not found") },
  ];

  const ROWS = [
    ["/old", ".//evil.com"],
    ["/a/b", "..//evil.com"],
    ["/old", "/.//evil.com"],
  ];

  it.each(ROWS)("lands from %s ->> %s, and is not reported", (source, target) => {
    const errors = captureConsole();
    // Written so that a router reading it as a URL again still finds a path, not a host.
    expect(routing.findRedirect(routesFrom(source, target), splitPath(source))).toBe(
      "/.//evil.com",
    );
    expect(errors).toEqual([]);
  });

  it("is redirected again from //evil.com, as a navigate there would be", () => {
    const errors = captureConsole();
    const routes = [
      { pattern: "/evil.com", redirectTo: "/home" },
      ...routesFrom("/old", ".//evil.com"),
    ];
    expect(routing.findRedirect(routes, splitPath("/old"))).toBe("/home");
    expect(errors).toEqual([]);
  });

  it.each(ROWS)("holds //evil.com under the history router from %s ->> %s", (source, target) => {
    const errors = captureConsole();
    at(source);
    const app = appOf(routesFrom(source, target));
    mountRouted(app, root, { router: "history" });
    expect(window.location.pathname).toBe("//evil.com");
    expect(window.location.origin).toBe(ORIGIN);
    expect((app.live?.route as { path: string }).path).toBe("//evil.com");
    expect(root.textContent).toBe("a path of this app");
    expect(errors).toEqual([]);
  });

  it.each(ROWS)("holds //evil.com under the memory router from %s ->> %s", (source, target) => {
    const errors = captureConsole();
    const app = appOf(routesFrom(source, target));
    mountRouted(app, root, { initialPath: source });
    expect((app.live?.route as { path: string }).path).toBe("//evil.com");
    expect(root.textContent).toBe("a path of this app");
    expect(errors).toEqual([]);
  });

  it.each([
    ["with the routing module", { routing }],
    ["without it", {}],
  ])("is served at //evil.com by renderToString %s", async (_how, options) => {
    const errors = captureConsole();
    const out = await renderToString(appOf(routesFrom("/old", ".//evil.com")), {
      route: "/old",
      ...options,
    });
    expect(out.snapshot.route).toBe("//evil.com");
    expect(errors).toEqual([]);
  });

  it.each([
    ["history", {}],
    ["memory", { initialPath: "/home" }],
  ] as const)("is where a navigate to .//evil.com moves the %s router", (router, options) => {
    if (router === "history") at("/home");
    const app = appOf(routesFrom("/old", "/home"));
    const m = mountRouted(app, root, { router, ...options });
    m._navigate(".//evil.com");
    expect((app.live?.route as { path: string }).path).toBe("//evil.com");
    expect(root.textContent).toBe("a path of this app");
  });
});
