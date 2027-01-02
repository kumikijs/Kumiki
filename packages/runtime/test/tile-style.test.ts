import {
  applyContainerProps,
  collectionTiles,
  inputTiles,
  layoutTiles,
  type MountedApp,
  mount,
  overlayTiles,
  type TileNode,
  type TileProps,
  type TileRenderer,
  textTiles,
} from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { appOf } from "./helpers/app.ts";
import { defined } from "./helpers/defined.ts";
import { control, freshRoot } from "./helpers/dom.ts";

const BUILT_IN = {
  ...layoutTiles,
  ...collectionTiles,
  ...overlayTiles,
  ...textTiles,
  ...inputTiles,
} as Record<string, TileRenderer | undefined>;

describe("a built-in renderer that a host's puts in a frame of its own", () => {
  it.each<[node: TileNode, css: string, value: string]>([
    [
      { kind: "grid", children: [], props: { cols: 4 } },
      "grid-template-columns",
      "repeat(4, minmax(0, 1fr))",
    ],
    [{ kind: "grid", children: [] }, "grid-template-columns", "repeat(3, minmax(0, 1fr))"],
    [
      { kind: "grid", children: [], props: { cols: [1, "auto", 2.5] } },
      "grid-template-columns",
      "minmax(0, 1fr) auto minmax(0, 2.5fr)",
    ],
    [
      { kind: "grid", children: [], props: { rows: ["40px", 1] } },
      "grid-template-rows",
      "40px 1fr",
    ],
    [{ kind: "column", children: [], props: { gap: "9px" } }, "gap", "9px"],
    [{ kind: "row", children: [], props: { gap: "9px" } }, "gap", "9px"],
    [{ kind: "box", children: [], props: { pad: "9px" } }, "padding", "9px"],
    [{ kind: "list", ordered: false, children: [], props: { pad: "9px" } }, "padding", "9px"],
    [{ kind: "overlay", children: [], props: { w: 90 } }, "width", "90px"],
    [{ kind: "text", text: "a", props: { color: "red" } }, "color", "red"],
    [{ kind: "heading", text: "a", props: { color: "red" } }, "color", "red"],
    [{ kind: "icon", name: "check", props: { color: "red" } }, "color", "red"],
    [{ kind: "fieldset", children: [], props: { pad: "9px" } }, "padding", "9px"],
  ])("styles the element it draws: $kind", (node, css, value) => {
    const root = freshRoot();
    const framed: TileRenderer = (each, ctx) => {
      const frame = document.createElement("section");
      frame.append(defined(BUILT_IN[each.kind], each.kind)(each as never, ctx));
      return frame;
    };
    const { dispose } = mount(
      appOf(() => node),
      root,
      { tiles: { [node.kind]: framed } },
    );
    onTestFinished(dispose);
    const drawn = control(root, `section > [data-kumiki-tile="${node.kind}"]`);
    expect(drawn.style.getPropertyValue(css)).toBe(value);
  });
});

describe("a container whose children a prop places", () => {
  const isPlaced = (node: Partial<TileNode>): boolean => {
    const root = freshRoot();
    onTestFinished(
      mount(
        appOf(() => ({ children: [], ...node }) as TileNode),
        root,
      ).dispose,
    );
    return root.firstElementChild?.hasAttribute("data-kumiki-placed") ?? false;
  };

  it.each<[props: TileProps | undefined, expected: boolean]>([
    [undefined, false],
    [{ pad: "sm" }, false],
    [{ gap: "sm" }, true],
    [{ gap: { md: "sm" } }, true],
    [{ align: "center" }, true],
    [{ justify: undefined } as unknown as TileProps, false],
    [{ gap: "sm", style: { color: "red" } }, true],
    [{ gap: "sm", style: { display: "flex" } }, false],
  ])("is marked for the rule that stands them in a column: %j", (props, expected) => {
    expect(isPlaced({ kind: "box", ...(props && { props }) })).toBe(expected);
  });

  it("is not one that stands them in a line by itself", () => {
    expect(isPlaced({ kind: "row", props: { gap: "sm" } })).toBe(false);
  });
});

describe("the words of what stands side by side, or is as narrow as they are", () => {
  it.each<[props: TileProps, expected: string]>([
    [{ w: 120 }, ""],
    [{ w: "min-content" }, "break-word"],
    [{ min_w: "min-content" }, "break-word"],
    [{ style: { display: "flex" } }, "break-word"],
    [{ style: { display: "inline-grid" } }, "break-word"],
    [{ style: { display: "flex", "overflow-wrap": "anywhere" } }, "anywhere"],
  ])("stay whole: %j", (props, expected) => {
    const root = freshRoot();
    onTestFinished(
      mount(
        appOf(() => ({ kind: "box", children: [], props })),
        root,
      ).dispose,
    );
    expect(control(root, "div").style.getPropertyValue("overflow-wrap")).toBe(expected);
  });
});

describe("a tile that a renderer by hand gives no props at first", () => {
  it("loses the look of having none with the first it is given", () => {
    let props: TileProps | undefined;
    const app = appOf(() => ({ kind: "skeleton", ...(props && { props }) })) as MountedApp;
    const root = freshRoot();
    onTestFinished(mount(app, root).dispose);
    const bone = control(root, "[data-kumiki-tile=skeleton]");
    expect(bone.style.minHeight).toBe("60px");
    props = { kind: "circle" };
    app._rerender?.();
    expect(control(root, "[data-kumiki-tile=skeleton]")).toBe(bone);
    expect([bone.style.height, bone.style.minHeight]).toEqual(["40px", ""]);
  });
});

describe("an element of a host's own renderer", () => {
  it("is given every prop that places what is in it, and lays it out as it likes", () => {
    const el = document.createElement("div");
    applyContainerProps(el, { gap: "9px", align: "center", justify: "between", wrap: true });
    expect(el.style.cssText.split("; ").sort()).toEqual([
      "align-items: center",
      "flex-wrap: wrap;",
      "gap: 9px",
      "justify-content: space-between",
    ]);
  });
});
