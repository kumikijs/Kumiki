import type { AppShape, MountedApp, Theme } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { ownSheet } from "./helpers/sheets.ts";

const BARE: Theme = {};
const LIGHT: Theme = { colors: { bg: "#ffffff" } };
const DARK: Theme = {
  colors: { bg: "#000000", fg: "#ffffff" },
  typography: { family: "serif", size: { md: "30px" }, "line-height": "2" },
};

let root: HTMLElement;
let host: HTMLElement;
let dispose: () => void;

beforeEach(() => {
  host = freshRoot();
  root = freshRoot(host);
});

afterEach(() => {
  dispose();
  host.remove();
  vi.restoreAllMocks();
});

/** Mounts an app whose theme is the one its slot names, and hands back what names another. */
function themed(first: string): (name: string) => void {
  const app: AppShape = bareApp({
    slots: { look: { value: first } },
    themes: { BARE, LIGHT, DARK },
    themeName: "look",
    root: () => ({ kind: "text", text: "plain" }),
  });
  dispose = mount(app, root, { styleHost: host }).dispose;
  return (name) => (app as MountedApp)._setSlot("look", name);
}

const page = (): [host: string, sheet: string | undefined] => [
  host.style.cssText,
  ownSheet(root, "theme")?.replaceAll(root.dataset.kumikiRoot ?? "", "app"),
];

describe("the page of a theme", () => {
  it.each(["LIGHT", "BARE"])("is the same for %s before and after another one", (name) => {
    const show = themed(name);
    const first = page();
    show("DARK");
    expect(page()).not.toEqual(first);
    show(name);
    expect(page()).toEqual(first);
  });

  it("is the same whichever theme the app started with", () => {
    themed("DARK")("LIGHT");
    const switched = page();
    dispose();
    themed("LIGHT");
    expect(page()).toEqual(switched);
  });

  it("is that of an app without a theme for a name no theme has", () => {
    const warned = captureConsole("warn");
    const show = themed("DARK");
    show("Nope");
    expect(page()).toEqual(["", ""]);
    expect(warned.join()).toContain("rendering with the built-in defaults");
    show("DARK");
    expect(host.style.color).toBe("#ffffff");
  });

  it("keeps what the host has of its own where the theme says nothing", () => {
    host.style.cssText = "background-color: beige; color: maroon; margin: 4px";
    const show = themed("DARK");
    expect(host.style.color).toBe("#ffffff");
    show("LIGHT");
    expect([host.style.color, host.style.fontFamily]).toEqual(["maroon", ""]);
    show("BARE");
    expect([host.style.backgroundColor, host.style.margin]).toEqual(["beige", "4px"]);
  });

  it.each([
    ["a background of several parts", "background-image: url(a.png); background-size: cover"],
    ["an image under a color", "background-image: url(a.png); background-color: beige"],
    ["what it has as important", "background-color: red !important; color: maroon !important"],
  ])("gives the host back %s", (_, style) => {
    host.style.cssText = style;
    const own = host.style.cssText;
    const show = themed("DARK");
    show("BARE");
    expect(host.style.cssText).toBe(own);
    show("DARK");
    dispose();
    expect(host.style.cssText).toBe(own);
  });

  it("leaves the host what the page gives it under a theme", () => {
    const show = themed("DARK");
    host.style.color = "navy";
    show("BARE");
    expect(host.style.color).toBe("navy");
    show("LIGHT");
    host.style.color = "green";
    show("BARE");
    expect(host.style.color).toBe("green");
  });

  it("is given back as the app is disposed, and a later one finds it as it is by then", () => {
    themed("DARK");
    dispose();
    expect(page()).toEqual(["", undefined]);
    host.style.cssText = "color: navy;";
    themed("BARE");
    expect(host.style.color).toBe("navy");
  });

  describe("with another app on it", () => {
    const beside = (extra: Partial<AppShape>): (() => void) =>
      mount(
        bareApp({ root: () => ({ kind: "text", text: "beside" }), ...extra }),
        freshRoot(host),
        { styleHost: host },
      ).dispose;

    it.each<[string, Partial<AppShape>]>([
      ["that has no theme", {}],
      ["that declares no theme", { themes: {} }],
      ["whose theme no theme has the name of", { themes: { LIGHT }, themeName: "Nope" }],
    ])("stays as it is beside one %s", (_, extra) => {
      captureConsole("warn");
      themed("DARK");
      const dark = page();
      const leave = beside(extra);
      expect(page()).toEqual(dark);
      leave();
      expect(page()).toEqual(dark);
    });

    it("is again that of the first once the second is disposed", () => {
      const show = themed("DARK");
      const dark = page();
      const leave = beside({ themes: { LIGHT }, themeName: "LIGHT" });
      expect(host.style.backgroundColor).toBe("#ffffff");
      leave();
      expect(page()).toEqual(dark);
      show("BARE");
      expect(host.style.cssText).toBe("");
    });
  });

  it("is not looked for by an app without a theme, which mounts ahead of the <body>", () => {
    const { body } = document;
    body.remove();
    try {
      const app = bareApp({ root: () => ({ kind: "text", text: "plain" }) });
      const target = document.createElement("div");
      dispose = mount(app, target).dispose;
      expect(target.textContent).toBe("plain");
    } finally {
      document.documentElement.append(body);
    }
  });
});
