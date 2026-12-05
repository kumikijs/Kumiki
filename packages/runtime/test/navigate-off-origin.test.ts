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

type Effect = "navigate" | "navigate-replace";
type RouterMode = "history" | "memory";

const page =
  (text: string): (() => TileNode) =>
  () => ({ kind: "text", text, props: {} });

/**
 * Two pages, `/a` and `/b`. A click on `go` emits `effect` with the path `target()` reads, and
 * leaving `/a` records that it ran.
 */
function navApp(effect: Effect, target: () => string): { app: AppShape; left: string[] } {
  const left: string[] = [];
  const reducers: ReducerSpec[] = [
    {
      name: "go",
      event: { kind: "ui", ev: "click" },
      apply: (s) => ({ slots: s, emits: [{ effect, args: [{ path: target() }] }] }),
    },
    {
      name: "leaveA",
      event: { kind: "lifecycle", name: 'route.leave("/a")' },
      apply: (s) => {
        left.push("/a");
        return { slots: s, emits: [] };
      },
    },
  ];
  const app = bareApp({
    caps: ["nav.push", "nav.replace"],
    root: () => ({ kind: "text", text: "", props: {} }),
    reducers,
    routes: [
      { pattern: "/a", tile: page("page a") },
      { pattern: "/b", tile: page("page b") },
      { pattern: "/404", tile: page("not found") },
    ],
  });
  return { app, left };
}

/** The document's own navigations and the history router's writes, each recording without moving anything. */
function watchNavigations() {
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
  const replace = vi.spyOn(window.location, "replace").mockImplementation(() => undefined);
  const pushState = vi.spyOn(window.history, "pushState");
  const replaceState = vi.spyOn(window.history, "replaceState");
  return { assign, replace, pushState, replaceState };
}

function mountAt(app: AppShape, router: RouterMode): MountedApp {
  if (router === "history") {
    window.history.replaceState(null, "", "/a");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
  }
  return mountRouted(app, root, { router });
}

const ROWS: { effect: Effect; router: RouterMode; document: "assign" | "replace" }[] = [
  { effect: "navigate", router: "history", document: "assign" },
  { effect: "navigate", router: "memory", document: "assign" },
  { effect: "navigate-replace", router: "history", document: "replace" },
  { effect: "navigate-replace", router: "memory", document: "replace" },
];

describe("runtime: a navigate or navigate-replace to another origin", () => {
  describe.each(ROWS)("$effect under the $router router", ({ effect, router, document }) => {
    it.each([
      ["https://example.com/away"],
      ["//example.com/away"],
      ["mailto:someone@example.com"],
    ])("navigates the document to %s, as a link to it would, and leaves the app where it was", async (target) => {
      const errors = captureConsole("error");
      const { app, left } = navApp(effect, () => target);
      const m = mountAt(app, router);
      const seen = watchNavigations();
      m._dispatch("go", {});
      await tick(0);
      expect(seen[document]).toHaveBeenCalledTimes(1);
      expect(seen[document]).toHaveBeenCalledWith(target);
      expect(seen[document === "assign" ? "replace" : "assign"]).not.toHaveBeenCalled();
      expect(seen.pushState).not.toHaveBeenCalled();
      expect(seen.replaceState).not.toHaveBeenCalled();
      expect(root.textContent).toBe("page a");
      expect(app.live?.route).toMatchObject({ path: "/a" });
      expect(left).toEqual([]);
      expect(errors).toEqual([]);
    });

    it.each([
      ["javascript:alert(1)"],
      ["data:text/html,<p>hi</p>"],
    ])("refuses %s, a scheme the runtime does not navigate to, as the effect's err", async (target) => {
      const errors = captureConsole("error");
      const { app, left } = navApp(effect, () => target);
      const m = mountAt(app, router);
      const seen = watchNavigations();
      m._dispatch("go", {});
      await tick(0);
      expect(seen.assign).not.toHaveBeenCalled();
      expect(seen.replace).not.toHaveBeenCalled();
      expect(seen.pushState).not.toHaveBeenCalled();
      expect(seen.replaceState).not.toHaveBeenCalled();
      expect(root.textContent).toBe("page a");
      expect(left).toEqual([]);
      expect(errors).toEqual([
        expect.stringContaining(`effect "${effect}" returned an error with no .err reducer`),
      ]);
      expect(errors[0]).toContain(
        `${JSON.stringify(target)} uses a scheme this runtime does not navigate to`,
      );
    });
  });

  it.each([
    ["navigate", "pushState"],
    ["navigate-replace", "replaceState"],
  ] as const)("%s still takes an absolute URL to the page's own origin through the history router", async (effect, write) => {
    const errors = captureConsole("error");
    const { app, left } = navApp(effect, () => new URL("/b", location.href).href);
    const m = mountAt(app, "history");
    const seen = watchNavigations();
    m._dispatch("go", {});
    await tick(0);
    expect(seen[write]).toHaveBeenCalledTimes(1);
    expect(seen.assign).not.toHaveBeenCalled();
    expect(seen.replace).not.toHaveBeenCalled();
    expect(root.textContent).toBe("page b");
    expect(left).toEqual(["/a"]);
    expect(errors).toEqual([]);
  });
});
