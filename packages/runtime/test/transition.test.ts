import type { MountedApp, TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { appOf } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

/** A CSS animation as far as a leaving tile drives one, which `end` runs to its end. */
class FakeAnimation {
  readonly animationName: string;
  readonly effect: { readonly target: Element };
  currentTime: number | null = 300;
  playState: AnimationPlayState = "running";
  reversed = false;
  readonly finished: Promise<void>;
  end!: () => void;
  cancel!: () => void;
  constructor(target: Element, animationName: string) {
    this.effect = { target };
    this.animationName = animationName;
    this.finished = new Promise((resolve, reject) => {
      this.end = resolve;
      this.cancel = () => reject(new Error("canceled"));
    });
  }
  finish(): void {}
  reverse(): void {
    this.reversed = true;
  }
}

let root: HTMLElement;
let animations: Map<Element, FakeAnimation>;

beforeEach(() => {
  root = freshRoot();
  animations = new Map();
  HTMLElement.prototype.getAnimations = function (this: HTMLElement) {
    return [...this.querySelectorAll(".kumiki-anim")].map((el) => {
      const name = [...el.classList].find((c) => /^kumiki-anim-(fade|slide)/.test(c)) ?? "";
      const known = animations.get(el) ?? new FakeAnimation(el, name.replace("-anim", ""));
      animations.set(el, known);
      return known as unknown as Animation;
    });
  };
});
afterEach(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
  root.remove();
});

const FADE = { transition: "fade" };

/** Mounts a column of what `children` returns, and hands back a render of what it returns next. */
function column(children: () => TileNode[]): { app: MountedApp; el: HTMLElement } {
  const app = appOf(() => ({ kind: "column", children: children() })) as MountedApp;
  mount(app, root);
  return { app, el: root.firstElementChild as HTMLElement };
}

const animationOf = (el: Element) => animations.get(el) as FakeAnimation;

describe("a tile with a transition that is no longer rendered", () => {
  it("stays, out of reach, until its transition has run backwards", async () => {
    const clicked = vi.fn();
    let shown = true;
    const { app, el } = column(() => [
      { kind: "text", text: "a", key: "a" },
      ...(shown
        ? [
            {
              kind: "box",
              key: "b",
              props: { ...FADE, id: "b" },
              children: [{ kind: "button", text: "go", props: { onClick: clicked } }],
            } as TileNode,
          ]
        : []),
    ]);
    const box = el.children[1] as HTMLElement;

    shown = false;
    app._rerender();
    expect([...el.children]).toContain(box);
    expect(box.inert).toBe(true);
    expect(box.getAttribute("aria-hidden")).toBe("true");
    expect(box.id).toBe("");
    box.querySelector("button")?.click();
    expect(clicked).not.toHaveBeenCalled();
    expect(animationOf(box).reversed).toBe(true);

    animationOf(box).end();
    await vi.waitFor(() => expect([...el.children]).not.toContain(box));
  });

  it("leaves the focus to the control that comes back in its place", () => {
    let shown = true;
    const { app, el } = column(() => [
      { kind: "input", key: "a" },
      ...(shown
        ? [
            {
              kind: "box",
              key: "b",
              props: FADE,
              children: [{ kind: "button", text: "go", props: { auto_focus: true } }],
            } as TileNode,
          ]
        : []),
    ]);
    el.querySelector("input")?.focus();

    shown = false;
    app._rerender();
    expect(document.activeElement?.tagName).toBe("INPUT");
    shown = true;
    app._rerender();
    expect(document.activeElement).toBe(el.querySelector("button"));
  });

  it("goes when its animation is canceled, as where it is hidden meanwhile", async () => {
    let shown = true;
    const { app, el } = column(() =>
      shown ? [{ kind: "text", text: "a", key: "a", props: FADE }] : [],
    );
    const text = el.firstElementChild as HTMLElement;
    shown = false;
    app._rerender();
    expect(el.firstElementChild).toBe(text);
    animationOf(text).cancel();
    await vi.waitFor(() => expect(el.childElementCount).toBe(0));
  });

  it("goes when its time is up, though the browser draws no frame to tell of the end", () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    let shown = true;
    const { app, el } = column(() =>
      shown ? [{ kind: "text", text: "a", key: "a", props: FADE }] : [],
    );
    const text = el.firstElementChild as HTMLElement;
    shown = false;
    app._rerender();
    vi.advanceTimersByTime(1000);
    expect(el.childElementCount).toBe(1);

    animationOf(text).playState = "finished";
    vi.advanceTimersByTime(1000);
    expect(el.childElementCount).toBe(0);
  });

  it("goes at once where nothing of it has shown", () => {
    let shown = true;
    const { app, el } = column(() =>
      shown ? [{ kind: "text", text: "a", key: "a", props: FADE }] : [],
    );
    const [animation] = el.getAnimations();
    (animation as Animation).currentTime = 0;
    shown = false;
    app._rerender();
    expect(el.childElementCount).toBe(0);
  });

  it("is there once when it comes back, at the time the leaving one had reached", () => {
    let ids = ["a", "b"];
    const { app, el } = column(() =>
      ids.map((id) => ({ kind: "text", text: id, key: id, props: FADE })),
    );
    const first = el.firstElementChild as HTMLElement;
    ids = ["b"];
    app._rerender();
    animationOf(first).currentTime = 120;
    ids = ["a", "b"];
    app._rerender();
    expect([...el.children].map((c) => c.textContent)).toEqual(["a", "b"]);
    expect(el.firstElementChild).not.toBe(first);
    expect(animationOf(el.firstElementChild as HTMLElement).currentTime).toBe(120);
  });

  it("starts from nothing shown where the one that left is off the page already", () => {
    let ids = ["a", "b"];
    const { app, el } = column(() =>
      ids.map((id) => ({ kind: "text", text: id, key: id, props: FADE })),
    );
    const first = el.firstElementChild as HTMLElement;
    ids = ["b"];
    app._rerender();
    first.remove();
    animationOf(first).currentTime = null;
    ids = ["a", "b"];
    app._rerender();
    expect([...el.children].map((c) => c.textContent)).toEqual(["a", "b"]);
    expect(animationOf(el.firstElementChild as HTMLElement).currentTime).toBe(300);
  });

  it.each<[string, TileNode, TileNode]>([
    [
      "another kind under its key",
      { kind: "box", key: "a", props: FADE, children: [] },
      { kind: "text", key: "a", text: "new", props: FADE },
    ],
    [
      "the other branch of an `if` under its key",
      { kind: "text", key: "a", text: "old", props: { ...FADE, _at: "Page.1" } },
      { kind: "text", key: "a", text: "new", props: { ...FADE, _at: "Page.2" } },
    ],
  ])("plays out beside %s", (_, before, after) => {
    let node = before;
    const { app, el } = column(() => [node]);
    const first = el.firstElementChild as HTMLElement;
    node = after;
    app._rerender();
    expect(el.children).toHaveLength(2);
    expect(el.children[0]).toBe(first);
    expect(animationOf(first).reversed).toBe(true);
    expect(el.children[1]?.textContent).toBe("new");
  });

  it("is there once when it takes the place back from one that has nothing to play out", () => {
    let home = true;
    const app = appOf(() =>
      home
        ? { kind: "text", text: "home", props: { ...FADE, _at: "App.1" } }
        : { kind: "text", text: "about", props: { _at: "App.2" } },
    );
    mount(app, root);
    const first = root.firstElementChild as HTMLElement;
    home = false;
    app._rerender?.();
    expect([...root.children].map((c) => c.textContent)).toEqual(["home", "about"]);
    animationOf(first).currentTime = 120;
    home = true;
    app._rerender?.();
    expect([...root.children].map((c) => c.textContent)).toEqual(["home"]);
    expect(animationOf(root.firstElementChild as HTMLElement).currentTime).toBe(120);
  });

  it("takes its controls out of their form, and its radios out of their group", () => {
    let old = true;
    const radio = (key: string): TileNode => ({
      kind: "fieldset",
      key,
      props: FADE,
      children: [{ kind: "radio", group: "size", selected: true } as TileNode],
    });
    const app = appOf(() => ({ kind: "form", children: [radio(old ? "old" : "new")] }));
    mount(app, root);
    const form = root.firstElementChild as HTMLFormElement;
    old = false;
    app._rerender?.();
    const [came, went] = [...form.querySelectorAll("fieldset")]
      .sort((a, b) => Number(a.inert) - Number(b.inert))
      .map((f) => f.querySelector("input") as HTMLInputElement);
    expect(went?.getAttribute("form")).toBe("");
    expect(went?.name).toBe("");
    expect(came?.hasAttribute("form")).toBe(false);
    expect(came?.name).toBe("size");
  });
});

describe("a parent whose last child leaves", () => {
  const fading = (text: string, key: string): TileNode => ({
    kind: "text",
    text,
    key,
    props: FADE,
  });
  const texts = (el: Element) => [...el.childNodes].map((c) => c.textContent);

  it("takes it back while it is leaving, from the time it had reached", () => {
    let shown = true;
    const { app, el } = column(() => (shown ? [fading("a", "a")] : []));
    const first = el.firstElementChild as HTMLElement;
    shown = false;
    app._rerender();
    animationOf(first).currentTime = 120;
    shown = true;
    app._rerender();
    expect(texts(el)).toEqual(["a"]);
    expect(animationOf(el.firstElementChild as HTMLElement).currentTime).toBe(120);
  });

  it("keeps the one leaving while another comes in, and while the last one goes at once", () => {
    let children = [fading("a", "a"), { kind: "text", text: "b", key: "b" } as TileNode];
    const { app, el } = column(() => children);
    children = children.slice(1);
    app._rerender();
    children = [];
    app._rerender();
    expect(texts(el)).toEqual(["a"]);
    children = [{ kind: "text", text: "c", key: "c" }];
    app._rerender();
    expect(texts(el)).toEqual(["a", "c"]);
  });

  it("needs nothing to tell it by, as the page in a `route-outlet` has nothing", () => {
    let children: TileNode[] = [{ kind: "text", text: "page", props: FADE }];
    const reported: string[] = [];
    const app = appOf(() => ({ kind: "column", children }));
    mount(app, root, { onDiagnostic: (d) => reported.push(d.kind) });
    children = [];
    app._rerender?.();
    expect(texts(root.firstElementChild as HTMLElement)).toEqual(["page"]);
    expect(reported).toEqual([]);
  });

  it("shows what its renderer draws for no children, after the one leaving", () => {
    let children = [fading("a", "a")];
    const app = appOf(() => ({ kind: "list", children }));
    mount(app, root, {
      tiles: {
        list: (node, ctx) => {
          const ul = document.createElement("ul");
          for (const child of node.children) ul.append(ctx.render(child));
          if (node.children.length === 0) ul.append("No items");
          return ul;
        },
      },
    });
    const el = root.firstElementChild as HTMLElement;
    children = [];
    app._rerender?.();
    expect(texts(el)).toEqual(["a", "No items"]);
    children = [fading("a", "a")];
    app._rerender?.();
    expect(texts(el)).toEqual(["a"]);
  });

  it("keeps the title of a `modal` first", () => {
    let children = [fading("a", "a")];
    const app = appOf(() => ({ kind: "modal", title: "Sure?", children }));
    mount(app, root);
    const inner = root.firstElementChild?.firstElementChild as HTMLElement;
    children = [];
    app._rerender?.();
    expect(texts(inner)).toEqual(["Sure?", "a"]);
    children = [fading("b", "b")];
    app._rerender?.();
    expect(texts(inner)).toEqual(["Sure?", "a", "b"]);
  });
});

describe("the focus beside a tile that is leaving", () => {
  const field = (written: number, id: string): TileNode => ({
    kind: "input",
    value: "",
    written,
    props: { id },
  });

  it.each([
    [
      "goes to the control of its name that is drawn in its place",
      field(1, "title"),
      field(1, "title"),
      true,
    ],
    [
      "goes to no other control that is drawn in its place",
      field(1, "title"),
      field(2, "note"),
      false,
    ],
  ])("%s", (_, before, after, focused) => {
    let old = true;
    const { app, el } = column(() => [
      old
        ? { kind: "card", key: "a", props: FADE, children: [before] }
        : { kind: "box", key: "a", children: [after] },
    ]);
    el.querySelector("input")?.focus();
    old = false;
    app._rerender();
    expect(el.querySelectorAll("input")).toHaveLength(2);
    expect(document.activeElement).toBe(focused ? el.querySelectorAll("input")[1] : document.body);
  });
});

describe("a transition on a tile already on the page", () => {
  it("does not play again in a row that is moved, nor does what the row holds", () => {
    let ids = ["a", "b", "c"];
    const { app, el } = column(() =>
      ids.map((id) => ({
        kind: "box",
        key: id,
        props: FADE,
        children: [{ kind: "text", text: id, props: FADE }],
      })),
    );
    ids = ["c", "a", "b"];
    app._rerender();
    const settled = [...el.querySelectorAll("[data-kumiki-settled]")].map((c) => c.textContent);
    expect([...el.children].map((c) => c.textContent)).toEqual(ids);
    expect(settled).toEqual(["c", "c"]);
  });

  it("changes with the tile and does not play in again", () => {
    let props: Record<string, unknown> = { transition: "fade", transition_duration: "slow" };
    const app = appOf(() => ({ kind: "text", text: "a", props }));
    mount(app, root);
    const el = root.firstElementChild as HTMLElement;
    expect(el.className).toBe("kumiki-anim kumiki-anim-fade kumiki-anim-slow");
    expect(el.hasAttribute("data-kumiki-settled")).toBe(false);

    props = { transition: "slide-up" };
    app._rerender?.();
    expect(el.className).toBe("kumiki-anim kumiki-anim-slide-up");
    expect(el.hasAttribute("data-kumiki-settled")).toBe(true);

    props = {};
    app._rerender?.();
    expect(el.className).toBe("");
  });
});
