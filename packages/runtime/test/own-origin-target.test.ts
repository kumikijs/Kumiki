import type { AppShape, MountedApp, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountRouted } from "./helpers/routing.ts";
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
type RouterMode = "history" | "memory";

/**
 * `/a` holds a link to `target()` and a `go` reducer that emits `navigate` and
 * `navigate-replace` with it, and with `external`; `/b` and `/404` say which page the app is on.
 */
function targetApp(target: () => string, external = false): AppShape {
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
      { pattern: "/a", tile: page("page a", { kind: "link", to: target(), text: "go" }) },
      { pattern: "/b", tile: page("page b") },
      { pattern: "/404", tile: page("not found") },
    ],
  });
}

function mountAt(app: AppShape, router: RouterMode): MountedApp {
  if (router === "history") {
    window.history.replaceState(null, "", "/a");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
  }
  return mountRouted(app, root, { router });
}

function follow(m: MountedApp, how: How): void {
  if (how === "link") root.querySelector<HTMLAnchorElement>("a")?.click();
  else m._dispatch(how, {});
}

/** The document's own navigations, each recording without moving anything. */
function watchDocument() {
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
  const replace = vi.spyOn(window.location, "replace").mockImplementation(() => undefined);
  return { assign, replace };
}

const HOWS: How[] = ["link", "navigate", "navigate-replace"];
const ROUTERS: RouterMode[] = ["history", "memory"];
const ROWS = ROUTERS.flatMap((router) => HOWS.map((how) => ({ router, how })));

describe("runtime: a target naming the page's own origin goes to the router", () => {
  describe.each(ROWS)("a $how under the $router router", ({ router, how }) => {
    it.each([
      ["an absolute URL", (o: string) => `${o}/b`, { path: "/b", query: {} }],
      [
        "an absolute URL with a query and a hash",
        (o: string) => `${o}/b?tab=2#top`,
        { path: "/b", query: { tab: "2" }, hash: { _tag: "Some", _0: "top" } },
      ],
      ["a URL naming the page's host", (o: string) => `//${new URL(o).host}/b`, { path: "/b" }],
      [
        "an absolute URL whose path resolves",
        (o: string) => `${o}/x/../b`,
        { path: "/b", query: {} },
      ],
    ])("lands %s on its path", async (_, target, route) => {
      const errors = captureConsole("error");
      const m = mountAt(
        targetApp(() => target(location.origin)),
        router,
      );
      const seen = watchDocument();
      follow(m, how);
      await tick(0);
      expect(root.textContent).toContain("page b");
      expect(m.live?.route).toMatchObject(route);
      expect(seen.assign).not.toHaveBeenCalled();
      expect(seen.replace).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
    });

    it("lands an absolute URL whose path begins with `//` on that path, not on a host", async () => {
      const errors = captureConsole("error");
      const m = mountAt(
        targetApp(() => `${location.origin}//b`),
        router,
      );
      const seen = watchDocument();
      follow(m, how);
      await tick(0);
      expect(m.live?.route).toMatchObject({ path: "//b" });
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
      "memory",
    );
    vi.spyOn(location, "href", "get").mockReturnValue("about:srcdoc");
    vi.spyOn(location, "origin", "get").mockReturnValue("null");
    vi.spyOn(location, "protocol", "get").mockReturnValue("about:");
    vi.spyOn(document, "baseURI", "get").mockReturnValue("https://playground.example/run");
    const seen = watchDocument();
    follow(m, how);
    await tick(0);
    expect(seen[how === "navigate" ? "assign" : "replace"]).toHaveBeenCalledWith(target);
    expect(root.textContent).toContain("page a");
    expect(m.live?.route).toMatchObject({ path: "/a" });
    expect(errors).toEqual([]);
  });
});
