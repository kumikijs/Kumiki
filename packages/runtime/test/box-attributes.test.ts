import type { TileNode, TileProps } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appOf } from "./helpers/app.ts";
import { control, freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  root.remove();
});

const attributes = (el: Element): Record<string, string> =>
  Object.fromEntries([...el.attributes].map(({ name, value }) => [name, value]));

describe.each<[string, TileNode, Record<string, string>]>([
  ["check", { kind: "check", checked: false }, { type: "checkbox" }],
  ["radio", { kind: "radio" }, { type: "radio" }],
  ["switch", { kind: "switch", checked: false }, { type: "checkbox", role: "switch" }],
])("a %s", (kind, node, own) => {
  it("has its id, names and data on the <input>, and its class on the <label>", () => {
    let props: TileProps = {
      id: "a",
      class: "wide",
      test_id: "t",
      aria: { label: "One", describedby: "d" },
      "data-*": { "data-kind": "x" },
    };
    const app = appOf(() => ({ ...node, props }) as TileNode);
    mount(app, root);
    const label = control(root, "label");
    const input = control(root, "input");
    expect(attributes(label)).toEqual({ "data-kumiki-tile": kind, class: "wide" });
    expect(attributes(input)).toEqual({
      ...own,
      id: "a",
      "data-kumiki-test": "t",
      "aria-label": "One",
      "aria-describedby": "d",
      "data-kind": "x",
    });

    props = { id: "a", aria: { label: "Two" } };
    app._rerender?.();
    expect(control(root, "input")).toBe(input);
    expect(attributes(label)["data-kumiki-tile"]).toBe(kind);
    expect(label.classList).toHaveLength(0);
    expect(attributes(input)).toEqual({ ...own, id: "a", "aria-label": "Two" });
  });

  it("takes another role in place of its own", () => {
    mount(
      appOf(() => ({ ...node, props: { role: "menuitemcheckbox" } }) as TileNode),
      root,
    );
    expect(control(root, "input").getAttribute("role")).toBe("menuitemcheckbox");
  });

  it("draws its label after the box, and follows it", () => {
    let label = "Weekly";
    const app = appOf(() => ({ ...node, props: { label } }) as TileNode);
    mount(app, root);
    expect(control(root, "input").nextElementSibling?.outerHTML).toBe("<span>Weekly</span>");
    label = "Daily";
    app._rerender?.();
    expect(control(root, "label").textContent).toBe("Daily");
    label = "";
    app._rerender?.();
    expect(root.querySelector("span")).toBeNull();
  });
});
