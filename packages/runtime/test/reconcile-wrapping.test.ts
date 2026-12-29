import type { TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appOf } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { childAt, keyedRowsApp, layeredTiles, overlayLayers } from "./helpers/reconcile-apps.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  root.remove();
});

/** Every layer holds exactly the one tile it wraps, and the base child sits on the overlay. */
function expectIntactLayers(overlay: HTMLElement, layerCount: number): void {
  const layers = overlayLayers(overlay);
  expect(layers.length).toBe(layerCount);
  for (const layer of layers) {
    expect(layeredTiles(layer).length).toBe(1);
    expect(layer.style.position).toBe("absolute");
  }
  expect((overlay.children[0] as HTMLElement).dataset.kumikiTile).toBe("text");
  expect(overlay.children.length).toBe(layerCount + 1);
}

describe("an overlay's keyed children stay inside their layers", () => {
  it.each([
    ["across a reorder", ["c", "a", "b"]],
    ["when one is removed", ["a", "c"]],
    ["when the list grows", ["a", "b", "c", "d"]],
  ])("%s", (_label, after) => {
    let order = ["a", "b", "c"];
    const app = keyedRowsApp(() => order, "overlay");
    const { dispose } = mount(app, root);
    expectIntactLayers(root.firstElementChild as HTMLElement, 2);

    order = after;
    app._rerender?.();

    const overlay = root.firstElementChild as HTMLElement;
    expectIntactLayers(overlay, after.length - 1);
    expect([...(overlay.textContent ?? "").matchAll(/row (\w)/g)].map((m) => m[1]).sort()).toEqual(
      [...after].sort(),
    );
    dispose();
  });

  it("splices a rebuilt wrapped child into its wrapper, not onto the parent", () => {
    let level = 2;
    const app = appOf(() => ({
      kind: "overlay",
      children: [
        { kind: "text", text: "base", key: "a" },
        { kind: "heading", text: "wrapped", key: "b", props: { level } },
      ],
    }));
    const { dispose } = mount(app, root);
    const overlay = root.firstElementChild as HTMLElement;
    const layer = overlayLayers(overlay)[0] as HTMLElement;

    level = 1;
    app._rerender?.();

    expect(overlayLayers(overlay)[0]).toBe(layer);
    expect(layeredTiles(layer).map((el) => el.tagName)).toEqual(["H1"]);
    expect(overlay.children.length).toBe(2);
    dispose();
  });

  it("gives a wrapped child of another kind one wrapper, in the place of the one before", () => {
    let secondKind: "text" | "heading" = "text";
    const app = appOf(() => ({
      kind: "overlay",
      children: [
        { kind: "text", text: "base", key: "a" },
        { kind: secondKind, text: "second", key: "b" },
        { kind: "text", text: "third", key: "c" },
      ],
    }));
    const { dispose } = mount(app, root);
    const overlay = root.firstElementChild as HTMLElement;
    secondKind = "heading";
    app._rerender?.();
    expectIntactLayers(overlay, 2);
    expect(
      overlayLayers(overlay)
        .flatMap(layeredTiles)
        .map((el) => el.tagName),
    ).toEqual(["H1", "SPAN"]);
    dispose();
  });

  it("re-wraps a newcomer that joins a one-child overlay", () => {
    let order = ["solo"];
    const app = keyedRowsApp(() => order, "overlay");
    const { dispose } = mount(app, root);
    expect(overlayLayers(root.firstElementChild as HTMLElement)).toEqual([]);

    order = ["solo", "b"];
    app._rerender?.();

    const overlay = root.firstElementChild as HTMLElement;
    expectIntactLayers(overlay, 1);
    expect(overlayLayers(overlay)[0]?.textContent).toBe("row b");
    dispose();
  });

  it("still takes the keyed path for a one-child overlay with no newcomer", () => {
    let text = "one";
    const app = appOf(() => ({ kind: "overlay", children: [{ kind: "text", text, key: "solo" }] }));
    const { dispose } = mount(app, root);
    const overlay = root.firstElementChild as HTMLElement;
    const solo = childAt(overlay, 0);

    text = "two";
    app._rerender?.();

    expect(root.firstElementChild).toBe(overlay);
    expect(childAt(overlay, 0)).toBe(solo);
    expect(solo.textContent).toBe("two");
    dispose();
  });
});

describe("a keyed list in each built-in container", () => {
  const CONTAINERS: ReadonlyArray<TileNode["kind"]> = [
    "page",
    "column",
    "row",
    "card",
    "box",
    "form",
    "grid",
    "stack",
    "region",
    "scroll",
    "panel",
    "fieldset",
    "overlay",
    "list",
    "list-item",
    "table",
    "table-head",
    "table-body",
    "table-row",
    "table-cell",
    "modal",
    "drawer",
    "popover",
    "tooltip",
    "route-outlet",
    "details",
  ];

  const rowsOf = (parent: Element) =>
    new Map(
      [...parent.querySelectorAll('[data-kumiki-tile="text"]')].map((el) => [el.textContent, el]),
    );

  it.each(CONTAINERS)("keeps each row's element in a %s, whichever come, go and move", (kind) => {
    let order = ["a", "b", "c"];
    const app = keyedRowsApp(() => order, kind);
    const { dispose } = mount(app, root);
    const parent = root.firstElementChild as HTMLElement;
    const before = rowsOf(parent);
    expect([...before.keys()]).toEqual(["row a", "row b", "row c"]);

    order = ["d", "c", "a"];
    app._rerender?.();

    const after = rowsOf(parent);
    expect(root.firstElementChild).toBe(parent);
    expect([...after.keys()]).toEqual(["row d", "row c", "row a"]);
    expect(after.get("row c")).toBe(before.get("row c"));
    expect(after.get("row a")).toBe(before.get("row a"));

    order = ["a", "b", "c", "d"];
    app._rerender?.();
    expect([...rowsOf(parent).keys()]).toEqual(["row a", "row b", "row c", "row d"]);
    expect(rowsOf(parent).get("row a")).toBe(before.get("row a"));
    dispose();
  });
});

it("leaves in a layer the node that is also the overlay's base", () => {
  const line: TileNode = { kind: "divider", key: "line" };
  let n = 0;
  const app = appOf(() => ({
    kind: "overlay",
    children: [
      line,
      { kind: "column", key: "c", children: [line, { kind: "text", key: "n", text: `n${n}` }] },
    ],
  }));
  const { dispose } = mount(app, root);
  const overlay = root.firstElementChild as HTMLElement;
  const drawn = () => overlay.outerHTML.replaceAll(/n\d/g, "n");
  const before = drawn();
  n = 1;
  app._rerender?.();
  expect(overlay.textContent).toBe("n1");
  expect(drawn()).toBe(before);
  dispose();
});

describe("an overlay's align", () => {
  it("lays out the layers it already has, and those that join it", () => {
    let align = "top-left";
    let order = ["base", "b"];
    const app = appOf(() => ({
      kind: "overlay",
      props: { align },
      children: order.map((id) => ({ kind: "text" as const, text: id, key: id })),
    }));
    const { dispose } = mount(app, root);
    const overlay = root.firstElementChild as HTMLElement;
    const sides = () =>
      overlayLayers(overlay).map((l) => [l.style.alignItems, l.style.justifyContent]);
    expect(sides()).toEqual([["flex-start", "flex-start"]]);

    align = "bottom-right";
    order = ["base", "b", "c"];
    app._rerender?.();
    expect(sides()).toEqual([
      ["flex-end", "flex-end"],
      ["flex-end", "flex-end"],
    ]);
    dispose();
  });
});
