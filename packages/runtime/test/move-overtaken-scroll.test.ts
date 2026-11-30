import type { AppShape, ParsedRoute, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer } from "./helpers/app.ts";
import { dialogs } from "./helpers/confirm.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountRouted, popTo } from "./helpers/routing.ts";
import { thrownBy } from "./helpers/thrown.ts";

let root: HTMLElement;
/** Each scroll the runtime made, in order: `to x,y` for `window.scrollTo`, `#id` for `scrollIntoView`. */
let scrolls: string[];

beforeEach(() => {
  root = freshRoot();
  scrolls = [];
  vi.spyOn(window, "scrollTo").mockImplementation((x?: unknown, y?: unknown) => {
    scrolls.push(`to ${x},${y}`);
  });
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
    scrolls.push(`#${this.id}`);
  });
  // Where every page is left, so a return to one has a position to restore.
  vi.spyOn(window, "scrollY", "get").mockReturnValue(120);
  window.history.replaceState(null, "", "/a");
});
afterEach(() => {
  for (const d of dialogs()) d.remove();
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  root.remove();
});

type Emit = { effect: string; args: unknown[] };
const NO_KEY = new Error("no key for Notice");

/**
 * Two pages. `/a` always shows the `Section` (`id="sec"`) and `Other` (`id="other"`) tiles, and at
 * `#sec` the `Notice` tile too; `/b` shows `Other`. What `notice` holds is what `Notice`'s
 * `tile.mount` reducer emits, and what `enterB` holds is what `/b`'s `route.enter` reducer emits.
 * With `guard`, leaving `/a` asks first. `save` throws as it is dispatched.
 */
function overtakingApp() {
  const set = { notice: [] as Emit[], enterB: [] as Emit[], guard: false };
  const emitting = (event: string, emits: () => Emit[]): ReducerSpec =>
    lifecycleReducer(event, (s) => ({ slots: s, emits: emits() }));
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
  const answered = (name: string): ReducerSpec => ({
    name,
    event: { kind: "ui", ev: "click" },
    apply: (s) => ({ slots: s, emits: [] }),
  });
  const app: AppShape = bareApp({
    caps: ["nav.push", "nav.replace", "nav.back", "notification.show"],
    effects: { save: keylessEffect("save", () => NO_KEY) },
    reducers: [
      emitting('tile.mount("Notice")', () => set.notice),
      emitting('route.enter("/b")', () => set.enterB),
      emitting('route.leave("/a")', () => (set.guard ? [confirm] : [])),
      answered("yes"),
      answered("no"),
    ],
    routes: [
      { pattern: "/a", tile: pageA },
      { pattern: "/b", tile: () => tile("Other", "other") },
    ],
  });
  return { app, set };
}

const to = (path: string): Emit => ({ effect: "navigate", args: [{ path }] });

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
    scrolls = [];
    expect(thrownBy(() => m._navigate("/a#sec"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/a", hash: { _tag: "Some", _0: shownHash } });
    expect(scrolls).toEqual(scrolled);
  });

  it("Back to #sec whose render moves on to #other does not return to where #sec was left after it", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    m._navigate("/a#sec");
    m._navigate("/a#other");
    set.notice = [to("#other")];
    scrolls = [];
    expect(thrownBy(popTo("/a#sec"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/a", hash: { _tag: "Some", _0: "other" } });
    expect(scrolls).toEqual(["#other"]);
  });

  it("a move to /b whose route.enter jumps on to #other there does not scroll to the top after the jump", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    set.enterB = [to("#other")];
    scrolls = [];
    expect(thrownBy(() => m._navigate("/b"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/b", hash: { _tag: "Some", _0: "other" } });
    expect(scrolls).toEqual(["#other"]);
  });

  it("still hands on what the overtaken move's render threw", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    set.notice = [to("#other"), { effect: "save", args: [] }];
    scrolls = [];
    expect(thrownBy(() => m._navigate("/a#sec"))).toBe(NO_KEY);
    expect(scrolls).toEqual(["#other"]);
  });

  it("still scrolls when a leave guard holds the move its render made, since its own page is still shown", () => {
    const { app, set } = overtakingApp();
    const m = mountRouted(app, root, { router: "history" });
    set.notice = [to("/b")];
    set.guard = true;
    scrolls = [];
    expect(thrownBy(() => m._navigate("/a#sec"))).toBeUndefined();
    expect(app.live?.route).toMatchObject({ path: "/a", hash: { _tag: "Some", _0: "sec" } });
    expect(dialogs()).toHaveLength(1);
    expect(scrolls).toEqual(["#sec"]);
  });
});
