import type { MountedApp, TileNode, TileProps } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { appOf } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { serverElement } from "./helpers/ssr-elements.ts";

const box = (props: TileProps): TileNode => ({ kind: "box", children: [], props });

/** Mount a box with `before`, render it again with `after`, and hand back its style. */
function restyled(before: TileProps, after: TileProps): CSSStyleDeclaration {
  let props = before;
  const app = appOf(() => box(props));
  const root = freshRoot();
  const handle = mount(app, root);
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  props = after;
  (app as MountedApp)._rerender();
  return (root.firstElementChild as HTMLElement).style;
}

describe("a prop whose value changes", () => {
  it.each([
    ["weight", { weight: "bold" }, { weight: "regular" }, "font-weight"],
    ["color", { color: "red" }, { color: "no such color" }, "color"],
  ])("to one CSS does not read leaves no trace of the %s before", (_, before, after, css) => {
    expect(restyled(before, after).getPropertyValue(css)).toBe("");
  });

  it("keeps the longhands written beside a shorthand", () => {
    const style = restyled({ pad: "4px", pad_x: "1px" }, { pad: "8px", pad_x: "1px" });
    expect(
      ["top", "right", "bottom", "left"].map((s) => style.getPropertyValue(`padding-${s}`)),
    ).toEqual(["8px", "1px", "8px", "1px"]);
  });
});

describe("a number", () => {
  const both = (props: TileProps, css: string): (string | undefined)[] => {
    const client = restyled({}, props);
    return [client, serverElement(box(props)).style].map((style) => style.getPropertyValue(css));
  };

  it.each([
    ["opacity", 0.5, "0.5"],
    ["z-index", 3, "3"],
    ["font-weight", 600, "600"],
    ["line-height", 2, "2"],
    ["flex-grow", 1, "1"],
    ["order", -1, "-1"],
    ["aspect-ratio", 1.5, "1.5 / 1"],
    ["--columns", 4, "4"],
    ["margin-top", -4, "-4px"],
    ["border-radius", 6, "6px"],
    ["column-width", 200, "200px"],
  ])("of a `style` has a unit where CSS asks for one: %s", (property, n, css) => {
    expect(both({ style: { [property]: n } }, property)).toEqual([css, css]);
  });

  it.each([
    ["pad", 16, "padding-left", "16px"],
    ["pad_y", 4, "padding-top", "4px"],
    ["gap", 12, "gap", "12px"],
    ["gap_x", 3, "column-gap", "3px"],
    ["radius", 8, "border-top-left-radius", "8px"],
    ["size", 20, "font-size", "20px"],
    ["w", 200, "width", "200px"],
    ["weight", 600, "font-weight", "600"],
    ["aspect", 2, "aspect-ratio", "2 / 1"],
  ])("of a prop is px where the prop takes a length: %s", (prop, n, property, css) => {
    expect(both({ [prop]: n }, property)).toEqual([css, css]);
  });
});

describe("the style attribute the server writes", () => {
  const served = (props: TileProps): string | null =>
    serverElement(box(props)).getAttribute("style");

  it.each([
    "400; position: fixed",
    "400;",
    "} position: fixed",
    "calc(1px; position: fixed",
    "calc(1px)) ; position: fixed",
    `"a; position: fixed`,
    `'a; position: fixed`,
    `"a\\"; position: fixed; x: "b"`,
    "/* ; position: fixed",
    "url(/*) ; position: fixed; x: url(*/)",
    `url(a"b) ; position: fixed; x: url("c)`,
    `"url(\n; position: fixed; x: a)"`,
    `\\75rl(/*) ; position: fixed; x: url(*/)`,
    "400 !important",
  ])("leaves out a value that would not stay one: %j", (value) => {
    expect(served({ weight: value, color: "red", style: { width: value } })).toBe("color: red");
  });

  it.each([
    "url(data:image/png;base64,iVBORw0KGgo=)",
    `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'/>")`,
    "url()",
    `"Helvetica Neue", 'Noto; Sans', sans-serif`,
    "linear-gradient(to right, rgb(0 0 0 / 50%), var(--edge, #fff))",
    `[full-start] minmax(1rem, 1fr) [main-start]`,
    "16px / 1.5 serif",
  ])("keeps a value that is one: %j", (value) => {
    expect(served({ style: { "--x": value } })).toBe(`--x: ${value}`);
  });

  it("leaves out a name that is no property's", () => {
    expect(served({ style: { "color: red; position": "fixed", width: "1px" } })).toBe("width: 1px");
  });
});
