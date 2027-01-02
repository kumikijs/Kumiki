import type { TileNode } from "@kumikijs/runtime";
import { mount, renderToString } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appOf, bareApp, mountApp } from "./helpers/app.ts";
import { control, freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  root.remove();
});

const label = (text: string, names: string, props = {}): TileNode => ({
  kind: "label",
  text,
  props: { ...props, for: names },
});
const editable = (props = {}): TileNode => ({ kind: "editable", text: "", props });
const column = (...children: TileNode[]): TileNode => ({ kind: "column", children });

const EDITABLE = "[data-kumiki-tile='editable']";

/** The text of each label that names the editable of `within`, or the name written for it. */
function namesOf(within: ParentNode): string[] {
  const field = control(within, EDITABLE);
  const ids = field.getAttribute("aria-labelledby")?.split(" ") ?? [];
  return ids.map((id) => control(within, `[id="${id}"]`).textContent ?? "");
}

describe("an editable", () => {
  it.each([
    ["one a user can edit", {}, {}],
    ["a disabled one", { disabled: true }, { "aria-disabled": "true" }],
    ["one for reading only", { readonly: true }, { "aria-readonly": "true", tabindex: "0" }],
  ])("is a field of several lines: %s", (_what, props, states) => {
    mount(
      appOf(() => editable(props)),
      root,
    );
    const names = ["role", "aria-multiline", "aria-disabled", "aria-readonly", "tabindex"];
    const field = control(root, EDITABLE);
    const told = names.flatMap((name) =>
      field.hasAttribute(name) ? [[name, field.getAttribute(name)]] : [],
    );
    expect(Object.fromEntries(told)).toEqual({
      role: "textbox",
      "aria-multiline": "true",
      ...states,
    });
  });

  it("keeps the role the program gives it", () => {
    mount(
      appOf(() => editable({ role: "searchbox" })),
      root,
    );
    expect(control(root, EDITABLE).getAttribute("role")).toBe("searchbox");
  });
});

describe("an editable and its label", () => {
  it.each([
    ["a label", [label("Bio", "bio")], ["Bio"]],
    ["each of two", [label("Bio", "bio"), label("in short", "bio")], ["Bio", "in short"]],
    ["one with an id", [label("Bio", "bio", { id: "l" })], ["Bio"]],
    ["none of another field", [label("Bio", "other")], []],
  ])("is named by %s", async (_what, labels, names) => {
    const app = () => appOf(() => column(...labels, editable({ id: "bio" })));
    mount(app(), root);
    expect(namesOf(root)).toEqual(names);
    const served = document.createElement("div");
    served.innerHTML = (await renderToString(app())).html;
    expect(namesOf(served)).toEqual(names);
  });

  it("is named by a label whose text and field change", () => {
    const app = mountApp(
      bareApp({
        slots: { text: { value: "Bio" }, names: { value: "bio" } },
        root: () =>
          column(
            label(String(app.live.text), String(app.live.names)),
            editable({ id: "bio", aria: { description: "Yours" } }),
          ),
      }),
    );
    const view = document.body.lastElementChild as HTMLElement;
    app._setSlot("text", "About you");
    expect(namesOf(view)).toEqual(["About you"]);
    app._setSlot("names", "other");
    expect(namesOf(view)).toEqual([]);
    expect(control(view, EDITABLE).getAttribute("aria-description")).toBe("Yours");
    view.remove();
  });

  it.each([
    { "aria-label": "Own" },
    { label: "Own" },
    { labelledby: "own" },
  ])("keeps the name the program writes: %j", (aria) => {
    mount(
      appOf(() => column(label("Bio", "bio"), editable({ id: "bio", aria }))),
      root,
    );
    const field = control(root, EDITABLE);
    const [written] = Object.values(aria);
    expect(field.getAttribute("aria-label") ?? field.getAttribute("aria-labelledby")).toBe(written);
  });

  it("is named by the label of its own view, where the page has two", () => {
    const app = () => appOf(() => column(label("Bio", "bio"), editable({ id: "bio" })));
    const other = freshRoot();
    mount(app(), root);
    mount(app(), other);
    const ids = [...document.querySelectorAll("label")].map((el) => el.id);
    expect(new Set(ids).size).toBe(2);
    expect([namesOf(root), namesOf(other)]).toEqual([["Bio"], ["Bio"]]);
    other.remove();
  });

  it("has the focus as the label is clicked", () => {
    mount(
      appOf(() => column(label("Bio", "bio"), editable({ id: "other" }), editable({ id: "bio" }))),
      root,
    );
    control(root, "label").click();
    expect((document.activeElement as HTMLElement).id).toBe("bio");
  });
});
