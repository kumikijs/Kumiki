import type { AppShape, ParsedRoute, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer } from "./helpers/app.ts";
import { answer, dialogs } from "./helpers/confirm.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountRouted, popTo, recordScrolls, type Scrolls } from "./helpers/routing.ts";
import { thrownBy } from "./helpers/thrown.ts";

let root: HTMLElement;
let scrolls: Scrolls;

beforeEach(() => {
  root = freshRoot();
  scrolls = recordScrolls();
});
afterEach(() => {
  for (const d of dialogs()) d.remove();
  root.remove();
});

type Emit = { effect: string; args: unknown[] };
type Page = "/a" | "/b";
const NO_KEY = new Error("no key for Notice");

/**
 * Three pages. `/a` always shows the `Section` (`id="sec"`) and `Other` (`id="other"`) tiles, and
 * at `#sec` the `Notice` tile too; `/b` and `/c` show `Other`. `Notice` has two `tile.mount`
 * reducers, which emit what `notice` and then `noticeThen` hold, and `/b` has two `route.enter`
 * reducers, which emit what `enterB` and then `enterBThen` hold. Leaving a page in `guarded` asks
 * first. `save` throws as it is dispatched.
 */
function overtakingApp() {
  const set = {
    notice: [] as Emit[],
    noticeThen: [] as Emit[],
    enterB: [] as Emit[],
    enterBThen: [] as Emit[],
    guarded: [] as Page[],
  };
  const emitting = (name: string, event: string, emits: () => Emit[]): ReducerSpec => ({
    ...lifecycleReducer(event, (s) => ({ slots: s, emits: emits() })),
    name,
  });
  const tile = (name: string, id: string): TileNode => ({
    kind: "box",
    children: [{ kind: "text", text: name }],
    props: { _tile: name, id },
  });
  const pageA = (): TileNode => {
    const hash = (app.live?.route as ParsedRoute | undefined)?.hash;
    const atSec = hash?._tag === "Some" && hash._0 === "sec";
    return {
      kind: "box",
      children: [
        tile("Section", "sec"),
        tile("Other", "other"),
        ...(atSec ? [tile("Notice", "notice")] : []),
      ],
    };
  };
  const confirm: Emit = {
    effect: "confirm",
    args: [{ title: "Leave?", message: "", onYes: "yes", onNo: "no" }],
  };
  const guard = (page: Page): ReducerSpec =>
    emitting(`guard${page}`, `route.leave("${page}")`, () =>
      set.guarded.includes(page) ? [confirm] : [],
    );
  const answered = (name: string): ReducerSpec => ({
    name,
    event: { kind: "ui", ev: "click" },
    apply: (s) => ({ slots: s, emits: [] }),
  });
  const app: AppShape = bareApp({
    caps: ["nav.push", "nav.replace", "nav.back", "notification.show"],
    effects: { save: keylessEffect("save", () => NO_KEY) },
    reducers: [
      emitting("notice", 'tile.mount("Notice")', () => set.notice),
      emitting("noticeThen", 'tile.mount("Notice")', () => set.noticeThen),
      emitting("enterB", 'route.enter("/b")', () => set.enterB),
      emitting("enterBThen", 'route.enter("/b")', () => set.enterBThen),
      guard("/a"),
      guard("/b"),
      answered("yes"),
      answered("no"),
    ],
    routes: [
      { pattern: "/a", tile: pageA },
      { pattern: "/b", tile: () => tile("Other", "other") },
      { pattern: "/c", tile: () => tile("Other", "other") },
    ],
  });
  return { app, set };
}

const to = (path: string): Emit => ({ effect: "navigate", args: [{ path }] });
const BACK: Emit = { effect: "navigate-back", args: [] };

describe("runtime: a move that another move overtakes before it scrolls", () => {
  it.each([
    {
      move: "a jump to #sec whose render moves on to #other",
      notice: [to("#other")],
      shownHash: "other",
      scrolled: ["#other"],
    },
    {
      move: "a jump to #sec whose render jumps to #sec again",
      notice: [to("#sec")],
      shownHash: "sec",
      scrolled: ["#sec"],
    },
  ])("$move scrolls only for the move that overtook it", ({ notice, shownHash, scrolled }) => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    set.notice = notice;
    scrolls.clear();
    expect(thrownBy(() => m._navigate("/a#sec"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/a", hash: { _tag: "Some", _0: shownHash } });
    expect(scrolls.made).toEqual(scrolled);
  });

  it("Back to #sec whose render moves on to #other does not return to where #sec was left after it", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    m._navigate("/a#sec");
    m._navigate("/a#other");
    set.notice = [to("#other")];
    scrolls.clear();
    expect(thrownBy(popTo("/a#sec"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/a", hash: { _tag: "Some", _0: "other" } });
    expect(scrolls.made).toEqual(["#other"]);
  });

  it("a move to /b whose route.enter jumps on to #other there does not scroll to the top after the jump", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    set.enterB = [to("#other")];
    scrolls.clear();
    expect(thrownBy(() => m._navigate("/b"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/b", hash: { _tag: "Some", _0: "other" } });
    expect(scrolls.made).toEqual(["#other"]);
  });

  it("a move to /b whose route.enter goes back under the memory router returns to where /a was left, and does not scroll to the top after it", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root);
    set.enterB = [BACK];
    scrolls.clear();
    expect(thrownBy(() => m._navigate("/b"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/a" });
    expect(scrolls.made).toEqual(["to 0,120"]);
  });

  it("still hands on what the overtaken move's render threw", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    set.notice = [to("#other"), { effect: "save", args: [] }];
    scrolls.clear();
    expect(thrownBy(() => m._navigate("/a#sec"))).toBe(NO_KEY);
    expect(scrolls.made).toEqual(["#other"]);
  });
});

describe("runtime: a move whose own navigation a leave guard holds", () => {
  it("still scrolls, since its own page is still shown", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    set.notice = [to("/b")];
    set.guarded = ["/a"];
    scrolls.clear();
    expect(thrownBy(() => m._navigate("/a#sec"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/a", hash: { _tag: "Some", _0: "sec" } });
    expect(dialogs()).toHaveLength(1);
    expect(scrolls.made).toEqual(["#sec"]);
  });

  it("Back to /b whose route.enter moves on to /c returns to where /b was left, not to the top", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    m._navigate("/b");
    scrolls.at(300);
    m._navigate("/a");
    scrolls.at(120);
    set.enterB = [to("/c")];
    set.guarded = ["/b"];
    scrolls.clear();
    expect(thrownBy(popTo("/b"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/b" });
    expect(dialogs()).toHaveLength(1);
    expect(scrolls.made).toEqual(["to 0,300"]);
  });

  it("a move to /b whose route.enter goes back under the memory router scrolls to the top, not to where /b was left", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root);
    m._navigate("/b");
    m._navigate("/a");
    set.enterB = [BACK];
    set.guarded = ["/b"];
    scrolls.clear();
    expect(thrownBy(() => m._navigate("/b"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/b" });
    expect(dialogs()).toHaveLength(1);
    expect(scrolls.made).toEqual(["to 0,0"]);
  });

  it("Back to #sec whose render moves on to /b returns to where #sec was left, and keeps that place once Yes leaves it", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    m._navigate("/a#sec");
    scrolls.at(300);
    m._navigate("/a#other");
    scrolls.at(120);
    set.notice = [to("/b")];
    set.guarded = ["/a"];
    scrolls.clear();
    expect(thrownBy(popTo("/a#sec"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/a", hash: { _tag: "Some", _0: "sec" } });
    expect(scrolls.made).toEqual(["to 0,300"]);
    // Where that return left the window, as a browser's would be.
    scrolls.at(300);
    answer(dialogs()[0], "yes");
    expect(app.live?.route).toMatchObject({ path: "/b" });
    set.notice = [];
    scrolls.clear();
    expect(thrownBy(popTo("/a#sec"))).toBeUndefined();
    expect(scrolls.made).toEqual(["to 0,300"]);
  });

  it.each([
    {
      move: "a move to /b whose route.enter moves on to /c and then back to /b",
      set: { enterB: [to("/c")], enterBThen: [to("/b")], guarded: ["/b"] as Page[] },
      go: "/b",
      shown: { path: "/b" },
      scrolled: ["to 0,0"],
    },
    {
      move: "a jump to #sec whose render moves on to /b and then back to #sec",
      set: { notice: [to("/b")], noticeThen: [to("/a#sec")], guarded: ["/a"] as Page[] },
      go: "/a#sec",
      shown: { path: "/a", hash: { _tag: "Some", _0: "sec" } },
      scrolled: ["#sec"],
    },
  ])("$move still scrolls, since withdrawing the held move moved nothing", ({
    set: settings,
    go,
    shown,
    scrolled,
  }) => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    Object.assign(set, settings);
    scrolls.clear();
    expect(thrownBy(() => m._navigate(go))).toBeUndefined();
    expect(app.live?.route).toMatchObject(shown);
    expect(dialogs()).toHaveLength(0);
    expect(scrolls.made).toEqual(scrolled);
  });
});
