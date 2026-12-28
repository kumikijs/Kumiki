import type { AppShape, MountedApp, Theme } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot, ownSheet } from "./helpers/dom.ts";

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
  ownSheet(root, "theme")?.textContent.replaceAll(root.dataset.kumikiRoot ?? "", "app"),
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
});
