import type { AppShape, MountedApp, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { targetDisposition } from "../src/router.ts";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountAt, pageAt, type RouterMode, watchNavigations } from "./helpers/routing.ts";
import { tick } from "./helpers/time.ts";

let root: HTMLElement;
beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

type How = "link" | "navigate" | "navigate-replace";

/**
 * `start` holds a link to `target()`, and `navigate` / `navigate-replace` reducers that emit the
 * effect they are named after with it, and with `external`; `/b`, `/docs/b` and `/404` say which
 * page the app is on.
 */
function targetApp(target: () => string, external = false, start = "/a"): AppShape {
  const emitting =
    (effect: "navigate" | "navigate-replace"): ReducerSpec["apply"] =>
    (s) => ({ slots: s, emits: [{ effect, args: [{ path: target(), external }] }] });
  const page =
    (text: string, ...rest: TileNode[]): (() => TileNode) =>
    () => ({ kind: "page", children: [{ kind: "heading", text }, ...rest] });
  return bareApp({
    caps: ["nav.push", "nav.replace"],
    root: () => ({ kind: "text", text: "", props: {} }),
    reducers: [
      { name: "navigate", event: { kind: "ui", ev: "click" }, apply: emitting("navigate") },
      {
        name: "navigate-replace",
        event: { kind: "ui", ev: "click" },
        apply: emitting("navigate-replace"),
      },
    ],
    routes: [
      { pattern: start, tile: page(`page ${start}`, { kind: "link", to: target(), text: "go" }) },
      { pattern: "/b", tile: page("page b") },
      { pattern: "/docs/b", tile: page("page /docs/b") },
      { pattern: "/404", tile: page("not found") },
    ],
  });
}

function follow(m: MountedApp, how: How): void {
  if (how === "link") root.querySelector<HTMLAnchorElement>("a")?.click();
  else m._dispatch(how, {});
}

/** The route the app shows at `path`: matched by `pattern`, with no params. */
function routeAt(
  path: string,
  { pattern = path, tab, hash }: { pattern?: string; tab?: string; hash?: string } = {},
) {
  return {
    path,
    pattern,
    params: {},
    query: tab === undefined ? {} : { tab },
    "query-all": tab === undefined ? {} : { tab: [tab] },
    hash: hash === undefined ? { _tag: "None" } : { _tag: "Some", _0: hash },
  };
}

const HOWS: How[] = ["link", "navigate", "navigate-replace"];
const ROUTERS: RouterMode[] = ["history", "memory"];
const ROWS = ROUTERS.flatMap((router) => HOWS.map((how) => ({ router, how })));

describe("runtime: a target naming the page's own origin goes to the router", () => {
  describe.each(ROWS)("a $how under the $router router", ({ router, how }) => {
    it.each([
      ["an absolute URL", (o: string) => `${o}/b`, routeAt("/b")],
      [
        "an absolute URL with a query and a hash",
        (o: string) => `${o}/b?tab=2#top`,
        routeAt("/b", { tab: "2", hash: "top" }),
      ],
      ["a URL naming the page's host", (o: string) => `//${new URL(o).host}/b`, routeAt("/b")],
      ["an absolute URL whose path resolves", (o: string) => `${o}/x/../b`, routeAt("/b")],
    ])("lands %s on its path", async (_, target, route) => {
      const errors = captureConsole("error");
      const m = mountAt(
        targetApp(() => target(location.origin)),
        root,
        router,
      );
      const seen = watchNavigations();
      follow(m, how);
      await tick(0);
      expect(root.textContent).toContain("page b");
      expect(m.live?.route).toEqual(route);
      expect(seen.assign).not.toHaveBeenCalled();
      expect(seen.replace).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
    });

    it("lands an absolute URL whose path begins with `//` on that path, not on a host", async () => {
      const errors = captureConsole("error");
      const m = mountAt(
        targetApp(() => `${location.origin}//b`),
        root,
        router,
      );
      const seen = watchNavigations();
      follow(m, how);
      await tick(0);
      expect(m.live?.route).toEqual(routeAt("//b", { pattern: "/b" }));
      expect(seen.assign).not.toHaveBeenCalled();
      expect(seen.replace).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
    });

    it("lands http:b, which names the page's scheme but no host, where a relative b leads: against the app's location, not the host page's", async () => {
      // The memory router is not at the document's URL, so the host page is elsewhere.
      if (router === "memory") {
        window.history.replaceState(null, "", "/host/page");
        onTestFinished(() => window.history.replaceState(null, "", "/"));
      }
      const errors = captureConsole("error");
      const m = mountAt(
        targetApp(() => "http:b", false, "/docs/intro"),
        root,
        router,
        "/docs/intro",
      );
      const seen = watchNavigations();
      follow(m, how);
      await tick(0);
      expect(m.live?.route).toEqual(routeAt("/docs/b"));
      expect(seen.assign).not.toHaveBeenCalled();
      expect(seen.replace).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
    });
  });

  it.each(
    HOWS.filter((how) => how !== "link"),
  )("a %s with external: true from a sandboxed frame, whose origin is opaque, leaves the app", async (how) => {
    const errors = captureConsole("error");
    const target = `${location.origin}/b`;
    const m = mountAt(
      targetApp(() => target, true),
      root,
      "memory",
    );
    pageAt("about:srcdoc", "null", "https://playground.example/run");
    const seen = watchNavigations();
    follow(m, how);
    await tick(0);
    expect(seen[how === "navigate" ? "assign" : "replace"]).toHaveBeenCalledWith(target);
    expect(root.textContent).toContain("page /a");
    expect(m.live?.route).toEqual(routeAt("/a"));
    expect(errors).toEqual([]);
  });
});

/** Targets on an origin that differs from the page's `http://localhost:3000` in one part only. */
const NEAR: [string, string][] = [
  ["the page's host on https:", "https://localhost:3000/b"],
  ["another port", "http://localhost:3001/b"],
  ["another port, naming no scheme", "//localhost:3001/b"],
  ["the loopback address in place of its host name", "http://127.0.0.1:3000/b"],
];

describe("runtime: a target that only nearly names the page's own origin stays off the router", () => {
  it.each(NEAR)("a link to %s is the browser's to follow: %s", (_, target) => {
    expect(targetDisposition(target)).toBe("browser");
  });

  describe.each(
    ROUTERS.flatMap((router) =>
      (["navigate", "navigate-replace"] as const).map((how) => ({ router, how })),
    ),
  )("a $how with external: true under the $router router", ({ router, how }) => {
    it.each(
      NEAR,
    )("sends %s to the document and leaves the app where it was: %s", async (_, target) => {
      const errors = captureConsole("error");
      const m = mountAt(
        targetApp(() => target, true),
        root,
        router,
      );
      const seen = watchNavigations();
      follow(m, how);
      await tick(0);
      expect(seen[how === "navigate" ? "assign" : "replace"]).toHaveBeenCalledWith(target);
      expect([...seen.pushState.mock.calls, ...seen.replaceState.mock.calls]).toEqual([]);
      expect(m.live?.route).toEqual(routeAt("/a"));
      expect(errors).toEqual([]);
    });
  });
});
