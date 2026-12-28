import type { AppShape, MountedApp, Theme } from "@kumikijs/runtime";
import { defineKumikiElement, mount } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot, freshTag, ownSheet } from "./helpers/dom.ts";

type Mounted = ReturnType<typeof mount>;

type Look = { bg: string; surface: string; hover: string; opacity: number };

const RED: Look = { bg: "rgb(250, 0, 0)", surface: "rgb(100, 0, 0)", hover: "red", opacity: 0.1 };
const BLUE: Look = { bg: "rgb(0, 0, 250)", surface: "rgb(0, 0, 100)", hover: "blue", opacity: 0.2 };

/** An app with a card that moves and a button, which names its themes and its motion as all do. */
function look({ bg, surface, hover, opacity }: Look): AppShape {
  const Dark: Theme = { colors: { bg: "#000000", fg: "#ffffff", surface: "#111111" } };
  return bareApp({
    slots: { theme: { value: "Light" } },
    themes: { Light: { colors: { bg, surface } }, Dark },
    themeName: "theme",
    motions: { Enter: { keyframes: { from: { opacity }, to: { opacity: 1 } } } },
    root: () => ({
      kind: "card",
      props: { motion: "Enter", transition: "fade" },
      children: [{ kind: "button", text: "go", props: { ":hover": { bg: hover } } }],
    }),
  });
}

const KINDS = ["theme", "motions", "states"] as const;

/** Everything on the page that styles the app in `target` alone. */
const styleOf = (target: HTMLElement): unknown => [
  target.style.cssText,
  ...KINDS.map((kind) => ownSheet(target, kind)?.textContent),
];

const opened: { dispose: () => void }[] = [];

afterEach(() => {
  for (const { dispose } of opened.splice(0)) dispose();
  document.body.replaceChildren();
});

function open(app: AppShape, target: HTMLElement, options = {}): Mounted {
  const handle = mount(app, target, options);
  opened.push(handle);
  return handle;
}

const place = {
  "the document": () => ({ host: document.body, options: {} }),
  "one shadow root": () => {
    const root = freshRoot().attachShadow({ mode: "open" });
    return { host: root.appendChild(document.createElement("div")), options: { styleRoot: root } };
  },
};

describe.each(Object.entries(place))("two apps in %s", (_, at) => {
  function two(): { a: HTMLElement; b: HTMLElement; apps: AppShape[]; handles: Mounted[] } {
    const { host, options } = at();
    const [a, b] = [freshRoot(host), freshRoot(host)];
    const apps = [look(RED), look(BLUE)];
    const handles = [open(apps[0]!, a, options), open(apps[1]!, b, options)];
    return { a, b, apps, handles };
  }

  it("have a theme, a motion and states of their own under the same names", () => {
    const { a, b } = two();
    for (const [target, mine, theirs] of [
      [a, RED, BLUE],
      [b, BLUE, RED],
    ] as const) {
      for (const [kind, text] of [
        ["theme", (l: Look) => l.surface],
        ["motions", (l: Look) => `opacity: ${l.opacity} `],
        ["states", (l: Look) => l.hover],
      ] as const) {
        const css = ownSheet(target, kind)?.textContent;
        expect(css).toContain(text(mine));
        expect(css).not.toContain(text(theirs));
      }
    }
  });

  it("leave each other as they are through a mount, a switch and a dispose", () => {
    const { host, options } = at();
    const [a, b] = [freshRoot(host), freshRoot(host)];
    const [first, second] = [look(RED), look(BLUE)];
    const { dispose } = open(first, a, options);
    const before = styleOf(a);
    const other = open(second, b, options);
    (second as MountedApp)._setSlot("theme", "Dark");
    expect(styleOf(a)).toEqual(before);
    const dark = styleOf(b);
    (first as MountedApp)._setSlot("theme", "Dark");
    expect(styleOf(a)).not.toEqual(before);
    (first as MountedApp)._setSlot("theme", "Light");
    expect(styleOf(a)).toEqual(before);
    dispose();
    expect(styleOf(b)).toEqual(dark);
    other.dispose();
  });

  it("take away with them what no other app uses", () => {
    const { host, options } = at();
    const under = host.getRootNode() as Document | ShadowRoot;
    const sheets = (): string[] => [...under.querySelectorAll("style")].map(({ id }) => id);
    const before = sheets();
    const [a, b] = [freshRoot(host), freshRoot(host)];
    const first = open(look(RED), a, options);
    const alone = sheets();
    const second = open(look(BLUE), b, options);
    expect(sheets().length).toBe(alone.length + KINDS.length);
    second.dispose();
    expect(sheets()).toEqual(alone);
    first.dispose();
    expect(sheets()).toEqual(before);
  });
});

describe("the page itself", () => {
  const page = document.body.style;

  it("is styled by the first app alone, and is as it was once that is disposed", () => {
    page.background = "beige";
    const [a, b] = [freshRoot(), freshRoot()];
    const first = open(look(RED), a);
    open(look(BLUE), b);
    expect([page.background, a.style.background, b.style.background]).toEqual([
      RED.bg,
      "",
      BLUE.bg,
    ]);
    first.dispose();
    expect([page.background, b.style.background]).toEqual(["beige", BLUE.bg]);
    page.background = "";
  });

  it("is the next app's to style once no app does", () => {
    const [a, b, c] = [freshRoot(), freshRoot(), freshRoot()];
    const first = open(look(RED), a);
    open(look(BLUE), b);
    first.dispose();
    open(look(RED), c);
    expect([page.background, c.style.background]).toEqual([RED.bg, ""]);
  });

  it("is not styled by an app in a page whose first app has no theme", () => {
    const [a, b] = [freshRoot(), freshRoot()];
    open(bareApp({ root: () => ({ kind: "text", text: "plain" }) }), a);
    open(look(BLUE), b);
    expect([page.background, b.style.background]).toEqual(["", BLUE.bg]);
  });

  it("keeps the look of an app that was mounted again before its first mount was disposed", () => {
    const root = freshRoot();
    const old = open(look(RED), root);
    open(look(BLUE), root);
    old.dispose();
    expect(page.background).toBe(BLUE.bg);
  });
});

it("styles each place an app is drawn in, until that is disposed", () => {
  open(look(RED), freshRoot());
  const app = look(BLUE);
  const [a, b] = [freshRoot(), freshRoot()];
  const first = open(app, a);
  open(app, b);
  expect([a.style.background, b.style.background]).toEqual([BLUE.bg, BLUE.bg]);
  first.dispose();
  (app as MountedApp)._setSlot("theme", "Dark");
  expect([a.style.background, b.style.background]).toEqual(["", "#000000"]);
});

it("styles an element of its own as a block, which shows a background behind the tiles in it", () => {
  open(look(RED), freshRoot());
  const tag = freshTag();
  defineKumikiElement(tag, () => look(BLUE));
  const el = document.body.appendChild(document.createElement(tag));
  expect(el.style.background).toBe(BLUE.bg);
  expect(ownSheet(el, "theme")?.textContent).toContain(`${tag} { display: block }`);
});
