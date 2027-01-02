import {
  type AppShape,
  defineKumikiElement,
  type MountOptions,
  mount,
  renderToString,
  type Theme,
  type TileNode,
} from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { ownSheet } from "./helpers/sheets.ts";

const theme = (bg: string): Theme => ({
  colors: { bg, fg: "#ffffff" },
  typography: { family: "serif" },
});

const pageTile = (): TileNode => ({
  kind: "page",
  props: { title: "Mine", description: "My own", og_image: "/mine.png", canonical: "/mine" },
  children: [{ kind: "card", children: [{ kind: "text", text: "x" }] }],
});

/** An app that says all it can of the page it is on. */
const talkative = (bg = "#101010"): AppShape =>
  bareApp({
    meta: { title: "App", description: "An app", ogImage: "/a.png", favicon: "/a.ico", lang: "ar" },
    themes: { Own: theme(bg) },
    themeName: "Own",
    root: pageTile,
  });

const page = (): string => document.documentElement.outerHTML;
/** The page around `target`, without the sheets and the toasts that are of what an app draws. */
const around = (target: HTMLElement): string => {
  const copy = document.documentElement.cloneNode(true) as HTMLElement;
  copy.querySelector(`#${target.id}`)?.remove();
  const ofApp = 'style[id^="kumiki-"]:not(#kumiki-page), [data-kumiki-toast-stack]';
  for (const el of copy.querySelectorAll(ofApp)) el.remove();
  return copy.outerHTML;
};

let host: HTMLElement;
let target: HTMLElement;
const HEAD =
  '<title>Host</title><meta name="description" content="Host"><link rel="icon" href="/h">';

beforeEach(() => {
  document.head.innerHTML = HEAD;
  document.body.innerHTML = '<h1>Host</h1><div id="target"></div>';
  host = document.body;
  target = document.getElementById("target") as HTMLElement;
});

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe("an app that is a part of a page", () => {
  it.each<[string, MountOptions]>([
    ["that keeps its path to itself", { router: "memory" }],
    ["that leaves the document to its host", { document: false }],
  ])("%s changes nothing around its target", (_, options) => {
    const before = page();
    const outside = around(target);
    const { dispose } = mount(talkative(), target, options);
    expect(around(target)).toBe(outside);
    expect(target.style.backgroundColor).toBe("#101010");
    dispose();
    expect(page()).toBe(before);
  });

  it("changes nothing of its page from a shadow root", () => {
    const shadow = target.attachShadow({ mode: "open" });
    const inner = document.createElement("div");
    shadow.append(inner);
    const before = page();
    const outside = around(target);
    const { dispose } = mount(talkative(), inner);
    expect(around(target)).toBe(outside);
    expect(inner.lang).toBe("ar");
    dispose();
    expect(page()).toBe(before);
  });

  it.each([
    {},
    { shadow: true },
    { router: "history" as const },
  ])("is an element with %o", (options) => {
    const name = `part-of-a-page-${Object.keys(options)[0] ?? "plain"}`;
    defineKumikiElement(name, () => talkative(), options);
    const before = page();
    const el = document.createElement(name);
    el.id = "target";
    target.replaceWith(el);
    expect(document.title).toBe("Host");
    expect(document.body.getAttributeNames()).toEqual([]);
    expect(document.documentElement.getAttributeNames()).toEqual([]);
    el.replaceWith(target);
    return new Promise((resolve) => setTimeout(resolve)).then(() => expect(page()).toBe(before));
  });

  it("speaks its own language and direction in each place it is shown, unless the host says another there", () => {
    const second = freshRoot();
    second.lang = "he";
    const app = bareApp({ meta: { lang: "ar", dir: "rtl" }, root: pageTile });
    const first = mount(app, target, { document: false });
    const other = mount(app, second);
    const said = () => [target, second].map((el) => [el.lang, el.dir]);
    expect(said()).toEqual([
      ["ar", "rtl"],
      ["he", "rtl"],
    ]);
    first.dispose();
    expect(target.getAttributeNames()).toEqual(["id"]);
    expect(said()[1]).toEqual(["he", "rtl"]);
    other.dispose();
    expect(second.getAttributeNames()).toEqual(["lang"]);
    second.remove();
  });

  it("shares a page with another of a different theme", () => {
    const second = freshRoot();
    const one = mount(talkative("#111111"), target, { document: false });
    const sheet = ownSheet(target, "theme");
    const two = mount(talkative("#222222"), second, { document: false });
    expect([target, second].map((el) => el.style.backgroundColor)).toEqual(["#111111", "#222222"]);
    expect(ownSheet(target, "theme")).toBe(sheet);
    two.dispose();
    expect(target.style.backgroundColor).toBe("#111111");
    one.dispose();
    second.remove();
  });
});

describe("an app that has the page", () => {
  it.each<[string, MountOptions]>([
    ["with the history of the browser", {}],
    ["by its option, whatever its router", { router: "memory", document: true }],
  ])("%s speaks for it, and gives all of it back", (_, options) => {
    const before = page();
    const { dispose } = mount(talkative(), target, options);
    expect(document.title).toBe("Mine");
    expect(document.documentElement.lang).toBe("ar");
    expect(document.querySelector('link[rel="icon"]')?.getAttribute("href")).toBe("/a.ico");
    expect(host.style.backgroundColor).toBe("#101010");
    expect(target.style.backgroundColor).toBe("");
    dispose();
    expect(page()).toBe(before);
  });

  it("says what its meta does while its page cannot be drawn", () => {
    const app = bareApp({
      meta: { title: "App" },
      root: () => {
        throw new Error("no page");
      },
    });
    const { dispose } = mount(app, target);
    expect(document.title).toBe("App");
    dispose();
    expect(document.title).toBe("Host");
  });

  it("leaves the browser to scroll the page again once it is gone", () => {
    const { dispose } = mount(bareApp({ routes: [{ pattern: "/", tile: pageTile }] }), target);
    expect(history.scrollRestoration).toBe("manual");
    dispose();
    expect(history.scrollRestoration).toBe("auto");
  });

  it("keeps the language the page is served in", async () => {
    document.documentElement.lang = "ja";
    const { html } = await renderToString(talkative());
    target.innerHTML = html;
    const { dispose } = mount(talkative(), target, { served: true });
    expect(document.documentElement.lang).toBe("ja");
    dispose();
    expect(document.documentElement.lang).toBe("ja");
    document.documentElement.removeAttribute("lang");
  });
});
