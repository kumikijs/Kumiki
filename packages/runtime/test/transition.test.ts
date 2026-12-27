import type { MountedApp, TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appOf } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

/** A CSS animation as far as a leaving tile drives one, which `end` runs to its end. */
class FakeAnimation {
  readonly animationName: string;
  currentTime = 300;
  reversed = false;
  readonly finished: Promise<void>;
  end!: () => void;
  cancel!: () => void;
  constructor(animationName: string) {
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
    const name = [...this.classList].find((c) => /^kumiki-anim-(fade|slide)/.test(c));
    if (!name) return [];
    const known = animations.get(this) ?? new FakeAnimation(name.replace("-anim", ""));
    animations.set(this, known);
    return [known as unknown as Animation];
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

  it("goes at once where nothing of it has shown", () => {
    let shown = true;
    const { app, el } = column(() =>
      shown ? [{ kind: "text", text: "a", key: "a", props: FADE }] : [],
    );
    const [animation] = (el.firstElementChild as HTMLElement).getAnimations();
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

describe("a transition on a tile already on the page", () => {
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
