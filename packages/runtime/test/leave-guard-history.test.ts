import type { AppShape, MountedApp, ReducerSpec } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { answer, dialogs } from "./helpers/confirm.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountAt, mountRouted, type RouterMode } from "./helpers/routing.ts";
import { tick } from "./helpers/time.ts";

let root: HTMLElement;
beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  root.remove();
});

type Emit = { effect: string; args: unknown[] };

const to = (path: string): Emit => ({ effect: "navigate", args: [{ path }] });
const replaceWith = (path: string): Emit => ({ effect: "navigate-replace", args: [{ path }] });
const BACK: Emit = { effect: "navigate-back", args: [{}] };
const ASK: Emit = { effect: "confirm", args: [{ title: "Discard?", onYes: "yes", onNo: "no" }] };

/**
 * Pages `/a` to `/e`, and `/old`, which redirects to `/e`. Leaving `/b` emits `guard` while `dirty`,
 * which Yes and a guard that navigates put off, and No emits `no`.
 */
function guardedApp({ guard = [ASK], no = [] }: { guard?: Emit[]; no?: Emit[] } = {}): AppShape {
  const ui = (name: string, apply: ReducerSpec["apply"]): ReducerSpec => ({
    name,
    event: { kind: "ui", ev: "click" },
    apply,
  });
  const app = bareApp({
    slots: { dirty: { value: true } },
    caps: ["nav.push", "nav.replace", "nav.back", "notification.show"],
    reducers: [
      lifecycleReducer('route.leave("/b")', (slots) => ({
        slots: { ...slots, dirty: slots.dirty && guard.includes(ASK) },
        emits: slots.dirty ? guard : [],
      })),
      ui("yes", (slots) => ({ slots: { ...slots, dirty: false }, emits: [] })),
      ui("no", (slots) => ({ slots, emits: no })),
      ui("back", (slots) => ({ slots, emits: [BACK] })),
      ui("clean", (slots) => ({ slots: { ...slots, dirty: false }, emits: [] })),
    ],
  });
  app.routes = [
    ...["a", "b", "c", "d", "e"].map((page) => ({
      pattern: `/${page}`,
      tile: () => ({ kind: "text", text: `page ${page}` }) as const,
    })),
    { pattern: "/old", redirectTo: "/e" },
  ];
  return app;
}

/** Mount a guarded app under `router` and go through `pages`, from the first to the last. */
function visiting(router: RouterMode, pages: string[], app = guardedApp()): MountedApp {
  const [first = "/a", ...rest] = pages;
  const m = mountAt(app, root, router, first);
  for (const page of rest) m._navigate(page);
  expect(shown(m)).toBe(pages.at(-1));
  return m;
}

const shown = (m: MountedApp): string => (m.live.route as { path: string }).path;

/** Where Back leads from the page shown, one press after another, with the guard off. */
function behind(m: MountedApp, presses: number): string[] {
  m._dispatch("clean", {});
  return Array.from({ length: presses }, () => {
    m._dispatch("back", {});
    return shown(m);
  });
}

const reply = (outcome: "yes" | "no"): void => {
  expect(dialogs()).toHaveLength(1);
  answer(dialogs()[0], outcome);
  expect(dialogs()).toEqual([]);
};

describe.each(["history", "memory"] as const)("the %s router around a leave guard", (router) => {
  const MOVES: [string, (m: MountedApp) => void][] = [
    ["navigate", (m) => m._navigate("/d")],
    ["navigate to a redirect", (m) => m._navigate("/old")],
    ["navigate-replace", (m) => m._navigate("/d", true)],
    ["Back", (m) => m._dispatch("back", {})],
  ];

  it.each(MOVES)("is where it was after No to a %s, however often it is asked", (_, move) => {
    const m = visiting(router, ["/a", "/c", "/b"]);
    const length = window.history.length;
    for (let i = 0; i < 3; i++) {
      move(m);
      expect(root.textContent).toBe("page b");
      reply("no");
      expect(root.textContent).toBe("page b");
      if (router === "history") expect(window.location.pathname).toBe("/b");
    }
    expect(window.history.length).toBe(length);
    expect(behind(m, 2)).toEqual(["/c", "/a"]);
  });

  it.each([
    { move: "navigate", go: MOVES[0]?.[1], at: "/d", entries: ["/b", "/c", "/a"] },
    { move: "navigate to a redirect", go: MOVES[1]?.[1], at: "/e", entries: ["/b", "/c", "/a"] },
    { move: "navigate-replace", go: MOVES[2]?.[1], at: "/d", entries: ["/c", "/a"] },
    { move: "Back", go: MOVES[3]?.[1], at: "/c", entries: ["/a"] },
  ])("has one entry for the page Yes to a $move leads to", ({ go, at, entries }) => {
    const m = visiting(router, ["/a", "/c", "/b"]);
    go?.(m);
    reply("no");
    go?.(m);
    reply("yes");
    expect(shown(m)).toBe(at);
    if (router === "history") expect(window.location.pathname).toBe(at);
    expect(behind(m, entries.length)).toEqual(entries);
  });

  it.each(MOVES)("leaves from the page shown when No to a %s goes on elsewhere", (_, move) => {
    const m = visiting(router, ["/a", "/c", "/b"], guardedApp({ no: [to("e?from=b")] }));
    move(m);
    answer(dialogs()[0], "no");
    reply("yes");
    expect(m.live.route).toMatchObject({ path: "/e", query: { from: "b" } });
    expect(behind(m, 3)).toEqual(["/b", "/c", "/a"]);
  });

  it.each(
    MOVES,
  )("drops a held %s for a navigation to the page shown, and adds no entry", (_, move) => {
    const m = visiting(router, ["/a", "/c", "/b"]);
    move(m);
    expect(dialogs()).toHaveLength(1);
    m._navigate("/b");
    expect(dialogs()).toEqual([]);
    expect(behind(m, 2)).toEqual(["/c", "/a"]);
  });

  it("drops a held navigate for navigate-back, which leads to the page shown", () => {
    const m = visiting(router, ["/a", "/c", "/b"]);
    m._navigate("/d");
    m._dispatch("back", {});
    expect(dialogs()).toEqual([]);
    expect(shown(m)).toBe("/b");
    expect(behind(m, 2)).toEqual(["/c", "/a"]);
  });

  it.each([
    { move: "navigate", go: MOVES[0]?.[1], guard: to("/e"), entries: ["/b", "/c", "/a"] },
    { move: "navigate", go: MOVES[0]?.[1], guard: replaceWith("/e"), entries: ["/b", "/c", "/a"] },
    { move: "Back", go: MOVES[3]?.[1], guard: to("/e"), entries: ["/b", "/c", "/a"] },
    { move: "Back", go: MOVES[3]?.[1], guard: replaceWith("/e"), entries: ["/c", "/a"] },
  ])("goes on from the page shown when the guard answers a $move with a $guard.effect", ({
    go,
    guard,
    entries,
  }) => {
    const m = visiting(router, ["/a", "/c", "/b"], guardedApp({ guard: [guard] }));
    go?.(m);
    expect(shown(m)).toBe("/e");
    expect(behind(m, entries.length)).toEqual(entries);
  });
});

describe("Back and Forward past a leave guard under the history router", () => {
  /** Have the history move some time after it is told to, as a browser's does. */
  function moveLater(): void {
    const go = window.history.go.bind(window.history);
    const later = (delta: number): void => void setTimeout(() => go(delta), 5);
    vi.spyOn(window.history, "go").mockImplementation((delta = 0) => later(delta));
    vi.spyOn(window.history, "back").mockImplementation(() => later(-1));
    vi.spyOn(window.history, "forward").mockImplementation(() => later(1));
  }

  /** `/a`, `/c`, `/b` and `/d` in the history, with `/b` shown. */
  function betweenPages(app = guardedApp()): MountedApp {
    const m = mountAt(app, root, "history", "/a");
    m._navigate("/c");
    m._navigate("/b");
    m._dispatch("clean", {});
    m._navigate("/d");
    window.history.back();
    m.live.dirty = true;
    expect(shown(m)).toBe("/b");
    return m;
  }

  const at = (): string => window.location.pathname;

  it.each([
    { move: "Back", delta: -1, held: "/c" },
    { move: "Forward", delta: 1, held: "/d" },
    { move: "a jump of two entries", delta: -2, held: "/a" },
  ])("goes back to the entry of the page shown after No to $move, twice in a row", async ({
    delta,
    held,
  }) => {
    const m = betweenPages();
    moveLater();
    for (let i = 0; i < 2; i++) {
      window.history.go(delta);
      await tick(10);
      expect(at()).toBe(held);
      reply("no");
      await tick(10);
      expect([at(), shown(m), dialogs().length]).toEqual(["/b", "/b", 0]);
    }
    m._dispatch("clean", {});
    const seen: string[] = [];
    for (const step of [1, -1, -1, -1]) {
      window.history.go(step);
      await tick(10);
      seen.push(shown(m));
    }
    expect(seen).toEqual(["/d", "/b", "/c", "/a"]);
  });

  it("makes the navigations asked for on the way back once it is there, in order", async () => {
    const m = betweenPages(guardedApp({ no: [to("/d"), to("/e")] }));
    moveLater();
    window.history.back();
    await tick(10);
    m.live.dirty = true;
    answer(dialogs()[0], "no");
    // The guard asks about `/d`, and then about `/e` in its place.
    await tick(10);
    expect(at()).toBe("/b");
    reply("yes");
    expect(at()).toBe("/e");
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      window.history.back();
      await tick(10);
      seen.push(shown(m));
    }
    expect(seen).toEqual(["/b", "/c", "/a"]);
  });

  it("follows a move the visitor makes before it is back", async () => {
    const m = betweenPages();
    moveLater();
    window.history.back();
    await tick(10);
    window.history.back();
    answer(dialogs()[0], "no");
    // Back to `/a` comes first, and the return, a step forward, then has the browser at `/c`.
    await tick(10);
    expect(at()).toBe("/c");
    reply("yes");
    expect([at(), shown(m)]).toEqual(["/c", "/c"]);
  });

  it("puts the URL back in place where another script's entry has no number", () => {
    const m = visiting("history", ["/a", "/b"]);
    window.history.pushState(null, "", "/c");
    window.dispatchEvent(new PopStateEvent("popstate"));
    reply("no");
    expect([at(), shown(m)]).toEqual(["/b", "/b"]);
  });

  it.each([
    { kind: "an object", state: { theirs: 1 }, kept: expect.objectContaining({ theirs: 1 }) },
    { kind: "a string", state: "theirs", kept: "theirs" },
  ])("keeps $kind that another script has as the state of the entry left", ({ state, kept }) => {
    window.history.replaceState(state, "", "/a");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    const m = mountRouted(guardedApp(), root, { router: "history" });
    m._navigate("/b");
    window.history.back();
    expect(window.history.state).toEqual(kept);
    reply("no");
    expect([at(), shown(m)]).toEqual(["/b", "/b"]);
  });

  it("puts the URL back in place when the browser gives up the return", async () => {
    const entry = { key: "b" };
    vi.stubGlobal("navigation", {
      currentEntry: entry,
      traverseTo: () => {
        const given = Promise.reject(new DOMException("given up", "AbortError"));
        return { committed: given, finished: given };
      },
    });
    const m = visiting("history", ["/b"]);
    entry.key = "a";
    window.history.pushState(null, "", "/a");
    window.dispatchEvent(new PopStateEvent("popstate"));
    reply("no");
    expect(at()).toBe("/a");
    await tick(0);
    expect([at(), shown(m)]).toEqual(["/b", "/b"]);
  });
});
