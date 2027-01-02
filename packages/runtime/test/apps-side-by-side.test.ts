import type { AppShape, MountedApp, Theme } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot, freshTag } from "./helpers/dom.ts";
import { type NamedSheet, ownSheet, sheetNames, sheetsIn } from "./helpers/sheets.ts";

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
  ...KINDS.map((kind) => ownSheet(target, kind)),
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
  "the document, which adopts their styles": () => ({
    host: document.body,
    options: { adoptStyles: true },
  }),
  "one shadow root, which adopts their styles": () => {
    const { host, options } = place["one shadow root"]();
    return { host, options: { ...options, adoptStyles: true } };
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
      ] as const) {
        const css = ownSheet(target, kind);
        expect(css).toContain(text(mine));
        expect(css).not.toContain(text(theirs));
      }
      const held = target.querySelector("button")?.style.cssText;
      expect(held).toContain(mine.hover);
      expect(held).not.toContain(theirs.hover);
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
    const sheets = (): string[] => sheetNames(host.getRootNode() as Document | ShadowRoot);
    const before = sheets();
    const [a, b] = [freshRoot(host), freshRoot(host)];
    const first = open(look(RED), a, options);
    const alone = sheets();
    const second = open(look(BLUE), b, options);
    expect(new Set(sheets()).size).toBe(alone.length + KINDS.length);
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

it("styles the custom element it is in as a block, unless that has a display of its own", () => {
  open(look(RED), freshRoot());
  const drawnIn = (display: string): HTMLElement => {
    const el = document.body.appendChild(document.createElement(freshTag()));
    el.style.display = display;
    open(look(BLUE), el);
    expect(el.style.background).toBe(BLUE.bg);
    return el;
  };
  const el = drawnIn("");
  expect(ownSheet(el, "theme")).toContain(
    `${el.localName}[data-kumiki-root="${el.dataset.kumikiRoot}"]:not([hidden]) { display: block }`,
  );
  expect(ownSheet(drawnIn("none"), "theme")).not.toContain("display: block");
});

it("has the page through any number of mounts in one place, none of them disposed", () => {
  const root = freshRoot();
  for (const app of [look(RED), look(BLUE), look(RED)]) open(app, root);
  expect([document.body.style.background, root.style.background]).toEqual([RED.bg, ""]);
});

it("counts as the first on the page with the document for a `styleRoot`", () => {
  const root = freshRoot();
  open(look(RED), root, { styleRoot: document });
  expect([document.body.style.background, root.style.background]).toEqual([RED.bg, ""]);
});

it("leaves the page to an app that was mounted in an element still to be put in it", () => {
  const [a, b] = [document.createElement("div"), document.createElement("div")];
  open(look(RED), a);
  open(look(BLUE), b);
  expect([document.body.style.background, b.style.background]).toEqual([RED.bg, BLUE.bg]);
});

it("gives an element two apps are told to style to the one that stays", () => {
  const styleHost = freshRoot();
  styleHost.style.background = "beige";
  const first = open(look(RED), freshRoot(), { styleHost });
  const second = open(look(BLUE), freshRoot(), { styleHost });
  expect(styleHost.style.background).toBe(BLUE.bg);
  second.dispose();
  expect(styleHost.style.background).toBe(RED.bg);
  first.dispose();
  expect(styleHost.style.background).toBe("beige");
});

it.each([
  ["has", {}],
  ["has adopted", { adoptStyles: true }],
])("%s its styles in each shadow root it is drawn in, for as long as it is", (_, options) => {
  const app = look(RED);
  const shadowed = (): HTMLElement =>
    freshRoot().attachShadow({ mode: "open" }).appendChild(document.createElement("div"));
  const [a, b] = [shadowed(), shadowed()];
  const sheets = (at: HTMLElement): NamedSheet[] => sheetsIn(at.getRootNode() as ShadowRoot);
  open(app, a, options);
  const view = open(app, b);
  expect(sheets(b)).toHaveLength(5);
  expect(sheets(b)).toEqual(sheets(a));
  (app as MountedApp)._setSlot("theme", "Dark");
  expect(sheets(b)).toEqual(sheets(a));
  view.dispose();
  expect(sheets(b)).toEqual([]);
  expect(sheets(a)).toHaveLength(5);
});

it("leaves the rules of a runtime that does not count who uses them", () => {
  const older = document.createElement("style");
  older.id = "kumiki-animations";
  document.head.append(older);
  open(look(RED), freshRoot()).dispose();
  expect(older.isConnected).toBe(true);
  older.remove();
});
