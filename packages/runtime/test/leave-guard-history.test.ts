import {
  type AppShape,
  type MountedApp,
  mount,
  type ReducerSpec,
  type Router,
  routing,
} from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer } from "./helpers/app.ts";
import { answer, dialogs } from "./helpers/confirm.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountAt, mountRouted, popTo, type RouterMode } from "./helpers/routing.ts";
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
 * which Yes and a guard that navigates elsewhere put off, and No emits `no`.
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
        slots: { ...slots, dirty: slots.dirty && (guard.includes(ASK) || guard.includes(BACK)) },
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

  it.each(MOVES)("stays when the guard answers a %s with navigate-back", (_, move) => {
    const m = visiting(router, ["/a", "/c", "/b"], guardedApp({ guard: [BACK] }));
    for (let i = 0; i < 2; i++) {
      move(m);
      expect([shown(m), root.textContent]).toEqual(["/b", "page b"]);
      if (router === "history") expect(window.location.pathname).toBe("/b");
    }
    expect(behind(m, 2)).toEqual(["/c", "/a"]);
  });
});

describe("a history the browser lets nobody write to", () => {
  const refusal = "The history refused the write";

  /** An app at `/b` whose history refuses from now on, with what `navigate` answered kept. */
  function refusing(app = guardedApp()): { m: MountedApp; errs: string[] } {
    const errs: string[] = [];
    app.reducers.push({
      name: "refused",
      event: { kind: "effect", effect: "navigate", outcome: "err" },
      apply: (slots, payload) => {
        errs.push((payload.$1 as { message: string }).message);
        return { slots, emits: [] };
      },
    });
    const m = visiting("history", ["/a", "/b"], app);
    for (const write of ["pushState", "replaceState"] as const) {
      vi.spyOn(window.history, write).mockImplementation(() => {
        throw new DOMException(refusal, "SecurityError");
      });
    }
    return { m, errs };
  }

  it("moves on from a page it has left, and says the write was refused", async () => {
    const { m, errs } = refusing(guardedApp({ guard: [] }));
    m.reducers.push({
      name: "go",
      event: { kind: "ui", ev: "click" },
      apply: (slots) => ({ slots, emits: [to("/d")] }),
    });
    m._dispatch("go", {});
    await tick(0);
    expect([shown(m), root.textContent, errs]).toEqual([
      "/d",
      "page d",
      [`SecurityError: ${refusal}`],
    ]);
    expect(window.location.pathname).toBe("/b");
  });

  it("moves on after Yes", () => {
    const { m } = refusing();
    m._navigate("/d");
    expect(() => answer(dialogs()[0], "yes")).toThrow(refusal);
    expect([shown(m), root.textContent, dialogs()]).toEqual(["/d", "page d", []]);
  });
});

describe("a router a host wrote before the runtime asked one to go back to an entry", () => {
  it("keeps the page shown after No, with its URL put back in place", () => {
    const entries = ["/a"];
    const heard = new Set<() => void>();
    const older: Router = {
      read: () => new URL(entries.at(-1) ?? "/", "http://host.invalid"),
      push: (path) => void entries.push(path),
      replace: (path) => void entries.splice(-1, 1, path),
      back: () => {
        entries.pop();
        for (const cb of heard) cb();
      },
      subscribe: (cb) => {
        heard.add(cb);
        return () => heard.delete(cb);
      },
    };
    const m = mountRouted(guardedApp(), root, {
      routing: { ...routing, createRouter: () => older },
    });
    m._navigate("/c");
    m._navigate("/b");
    m._navigate("d");
    reply("no");
    expect([shown(m), entries]).toEqual(["/b", ["/a", "/c", "/b"]]);
    m._dispatch("back", {});
    reply("no");
    expect([shown(m), entries]).toEqual(["/b", ["/a", "/b"]]);
    m._navigate("d");
    reply("yes");
    expect([shown(m), root.textContent]).toEqual(["/d", "page d"]);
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

  it("answers a navigation made on the way back once it is there", async () => {
    const answered: string[] = [];
    const outcome = (of: "ok" | "err"): ReducerSpec => ({
      name: of,
      event: { kind: "effect", effect: "navigate", outcome: of },
      apply: (slots, payload) => {
        const { message } = (payload.$1 ?? {}) as { message?: string };
        answered.push([of, shown(m), message].join(" ").trim());
        return { slots, emits: [] };
      },
    });
    const app = guardedApp({ no: [to("/d")] });
    app.effects.keyless = keylessEffect("keyless", () => new Error("no key"));
    app.reducers.push(
      outcome("ok"),
      outcome("err"),
      lifecycleReducer('route.enter("/d")', (slots) => ({
        slots,
        emits: slots.broken ? [{ effect: "keyless", args: [] }] : [],
      })),
    );
    app.slots.broken = { value: false };
    const m = betweenPages(app);
    const moved = (): void => void answered.push("moved");
    window.addEventListener("popstate", moved, { capture: true });
    onTestFinished(() => window.removeEventListener("popstate", moved, { capture: true }));
    moveLater();
    for (const broken of [false, true]) {
      window.history.back();
      await tick(10);
      answered.length = 0;
      m.live.dirty = true;
      m.live.broken = broken;
      answer(dialogs()[0], "no");
      m.live.dirty = false;
      await tick(10);
      expect(answered).toEqual(["moved", broken ? "err /d Error: no key" : "ok /d"]);
      window.history.back();
      await tick(10);
      expect(shown(m)).toBe("/b");
      m.live.dirty = true;
    }
  });

  it("answers a navigation that a move of the visitor's took the place of", async () => {
    const answered: string[] = [];
    const app = guardedApp({ no: [to("/e")] });
    app.reducers.push({
      name: "ok",
      event: { kind: "effect", effect: "navigate", outcome: "ok" },
      apply: (slots) => {
        answered.push(shown(m));
        return { slots, emits: [] };
      },
    });
    const m = betweenPages(app);
    moveLater();
    window.history.back();
    await tick(10);
    answered.length = 0;
    window.history.back();
    answer(dialogs()[0], "no");
    m._dispatch("clean", {});
    await tick(10);
    expect([shown(m), answered]).toEqual(["/c", ["/a"]]);
  });

  it("goes back to the page shown though another script has replaced its state", () => {
    const m = visiting("history", ["/a", "/c", "/b"], guardedApp({ no: [to("/e")] }));
    window.history.replaceState(null, "", "/b");
    window.history.back();
    expect(at()).toBe("/c");
    answer(dialogs()[0], "no");
    expect(at()).toBe("/b");
    // The guard now asks about `/e`, and stays asked for.
    reply("yes");
    expect([at(), shown(m)]).toEqual(["/e", "/e"]);
    expect(behind(m, 3)).toEqual(["/b", "/c", "/a"]);
  });

  it("goes back over an entry whose state another script replaced before the next was pushed", () => {
    const m = betweenPages();
    m._dispatch("clean", {});
    m._navigate("/e");
    m._navigate("/b");
    window.history.replaceState(null, "", "/b");
    m._navigate("/d");
    window.history.back();
    m.live.dirty = true;
    window.history.back();
    expect(at()).toBe("/e");
    reply("no");
    expect(at()).toBe("/b");
    expect(behind(m, 3)).toEqual(["/e", "/b", "/c"]);
  });

  it("makes the next navigation though the browser never gets back", async () => {
    const m = betweenPages();
    window.history.back();
    // The state is copied from the page's, and the entries ahead are gone.
    window.history.pushState({ ...window.history.state, theirs: 1 }, "", "/c?theirs");
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    vi.spyOn(window.history, "go").mockImplementation(() => undefined);
    reply("no");
    m._dispatch("clean", {});
    m._navigate("/e");
    expect(shown(m)).toBe("/b");
    vi.advanceTimersByTime(2000);
    expect([at(), shown(m)]).toEqual(["/e", "/e"]);
    window.history.back();
    expect([at(), shown(m)]).toEqual(["/b", "/b"]);
  });

  it("writes nothing once the app is unmounted on the way back", async () => {
    const entry = { key: "b" };
    vi.stubGlobal("navigation", {
      currentEntry: entry,
      traverseTo: () => {
        const given = tick(5).then(() => {
          throw new DOMException("given up", "AbortError");
        });
        return { committed: given, finished: given };
      },
    });
    window.history.replaceState(null, "", "/b");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    const handle = mount(guardedApp({ no: [to("/d")] }), root, { router: "history" });
    entry.key = "a";
    popTo("/a")();
    answer(dialogs()[0], "no");
    handle.dispose();
    window.history.replaceState(null, "", "/host");
    await tick(10);
    expect(at()).toBe("/host");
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
    { kind: "an array", state: ["theirs"], kept: ["theirs"] },
    { kind: "a Map", state: new Map([["theirs", 1]]), kept: new Map([["theirs", 1]]) },
    { kind: "a Date", state: new Date(0), kept: new Date(0) },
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
