import type { AppShape, MountedApp, TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { EVERY_KIND } from "./helpers/every-kind.ts";

const THEMES = {
  Light: {
    colors: { primary: "#00f", surface: "#eee" },
    spacing: { sm: "4px", lg: "20px" },
    typography: { size: { xxl: "40px" }, weight: { bold: "700" } },
    icons: { star: "M1 1h2" },
    errors: { nonempty: "Write one" },
  },
  // What this one leaves out is as it is with no theme.
  Dark: {
    colors: { primary: "#9cf" },
    spacing: { sm: "6px" },
    icons: { star: "M9 9h9" },
  },
};

const LOOKS: Record<string, unknown> = {
  color: "primary",
  ":hover": { bg: "primary" },
  ":focus": { pad: "sm" },
};

/** `node` in a page whose theme the slot `look` names, and that looks like one of it. */
function page(node: TileNode, look: string): { root: HTMLElement; switchTo(look: string): void } {
  const styled = { ...node, props: { ...LOOKS, ...node.props } } as TileNode;
  const app: AppShape = bareApp({
    slots: { look: { value: look }, draft: { value: "" } },
    themes: THEMES,
    themeName: "look",
    reducers: [
      {
        name: "look",
        event: { kind: "ui", ev: "click" },
        apply: (_, { $el }) => ({ slots: $el as Record<string, unknown>, emits: [] }),
      },
    ],
    root: () => ({ kind: "column", children: [structuredClone(styled)] }),
  });
  const root = freshRoot();
  const { dispose } = mount(app, root);
  onTestFinished(() => {
    dispose();
    root.remove();
  });
  return { root, switchTo: (to) => (app as MountedApp)._dispatch("look", { look: to }) };
}

/** The markup of `root`, less what is numbered anew for each mount. The order of a style says nothing. */
const markup = (root: HTMLElement): string =>
  root.innerHTML
    .replace(/"kumiki\d*-/g, '"')
    .replace(/style="([^"]*?);?"/g, (_, css: string) => css.split("; ").sort().join("; "));

/** What stands in `root`; the drawing in an icon is the theme's. */
const elements = (root: HTMLElement): Element[] =>
  [...root.querySelectorAll("*")].filter((el) => !el.closest("svg"));

describe("another theme", () => {
  const cases = Object.values(EVERY_KIND).flatMap(({ cases }) => cases);

  it.each(cases)("is drawn on the elements that are there: %s", (_, node) => {
    const { root, switchTo } = page(node, "Light");
    const light = markup(root);
    const before = elements(root);
    switchTo("Dark");
    expect(markup(root)).toBe(markup(page(node, "Dark").root));
    expect(markup(root)).not.toBe(light);
    expect(elements(root).map((el) => before.indexOf(el))).toEqual([...before.keys()]);
    switchTo("Light");
    expect(markup(root)).toBe(light);
  });
});
