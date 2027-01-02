import type { AppShape, MountedApp, MountHandle, TileNode } from "@kumikijs/runtime";
import * as runtime from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appOf, bareApp } from "./helpers/app.ts";
import { control, freshRoot, typeInto } from "./helpers/dom.ts";

let root: HTMLElement;
const mounted: MountHandle[] = [];

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  for (const handle of mounted.splice(0)) handle.dispose();
  root.remove();
});

function mount(app: AppShape, target: HTMLElement): MountHandle {
  const handle = runtime.mount(app, target);
  mounted.push(handle);
  return handle;
}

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
    served.innerHTML = (await runtime.renderToString(app())).html;
    expect(namesOf(served)).toEqual(names);
  });

  it("is named by a label whose text and field change", () => {
    const app = bareApp({
      slots: { text: { value: "Bio" }, names: { value: "bio" } },
      root: () =>
        column(
          label(String(app.live?.text), String(app.live?.names)),
          editable({ id: "bio", aria: { description: "Yours" } }),
        ),
    }) as MountedApp;
    mount(app, root);
    app._setSlot("text", "About you");
    expect(namesOf(root)).toEqual(["About you"]);
    app._setSlot("names", "other");
    expect(namesOf(root)).toEqual([]);
    expect(control(root, EDITABLE).getAttribute("aria-description")).toBe("Yours");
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

/** What a browser does once a page its user comes back to has loaded. */
function restore(...held: [el: HTMLInputElement, value: string][]): void {
  for (const [el, value] of held) el.value = value;
  window.dispatchEvent(new Event("pageshow"));
}

describe("a page its user comes back to", () => {
  const input = (id: string, props = {}): TileNode =>
    ({ kind: "input", props: { id }, ...props }) as TileNode;

  it("shows what its slots hold in the controls the browser filled in", () => {
    mount(
      bareApp({
        slots: { draft: { value: "" } },
        root: () => column(input("bound", { bind: "draft", value: "" }), input("free")),
      }),
      root,
    );
    const [bound, free] = [control(root, "#bound"), control(root, "#free")] as HTMLInputElement[];
    restore([bound as HTMLInputElement, "old"], [free as HTMLInputElement, "old"]);
    expect([bound?.value, free?.value]).toEqual(["", "old"]);
  });

  it("keeps what the user has entered by then", () => {
    mount(
      bareApp({
        slots: { code: { value: "", refine: () => false } },
        root: () =>
          column(
            input("bound", { bind: "code", value: "" }),
            input("one-way", { value: "", oneWay: true }),
          ),
      }),
      root,
    );
    for (const id of ["#bound", "#one-way"]) typeInto(control(root, id), "typed");
    window.dispatchEvent(new Event("pageshow"));
    expect([...root.querySelectorAll("input")].map((el) => el.value)).toEqual(["typed", "typed"]);
  });

  it("is left alone once the app is disposed", () => {
    const handle = mount(
      appOf(() => input("one-way", { value: "", oneWay: true })),
      root,
    );
    const field = control<HTMLInputElement>(root, "#one-way");
    handle.dispose();
    root.append(field);
    restore([field, "old"]);
    expect(field.value).toBe("old");
  });
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An app whose `email` slot takes an address alone, drawing `tiles` around its control. */
const addressed = (
  tiles: (field: TileNode) => TileNode[],
  props: Record<string, unknown> = {},
  value = "ada@example.com",
) =>
  bareApp({
    slots: {
      email: {
        value,
        refine: (v) => typeof v === "string" && EMAIL.test(v),
        refineKind: "email",
      },
    },
    root() {
      const shown = String(this.live?.email ?? value);
      return column(...tiles({ kind: "input", bind: "email", value: shown, props }));
    },
  });

/** What the attributes of the control in `within` say of its value: that it is refused, and why. */
function toldOf(within: ParentNode) {
  const field = control(within, "[data-kumiki-bind]");
  const ids = field.getAttribute("aria-describedby")?.split(" ") ?? [];
  return {
    invalid: field.getAttribute("aria-invalid"),
    by: ids.map((id) => within.querySelector(`[id="${id}"]`)?.textContent ?? `(${id})`),
  };
}

describe("a control bound to a slot with conditions", () => {
  const message: TileNode = { kind: "error", field: "email" };
  const why = "Invalid email format";

  it("says that the value it shows is refused, and where the reason is", () => {
    mount(
      addressed((field) => [field, { ...message }]),
      root,
    );
    const field = control<HTMLInputElement>(root, "input");
    expect(toldOf(root)).toEqual({ invalid: null, by: [""] });
    typeInto(field, "ada@");
    expect(toldOf(root)).toEqual({ invalid: "true", by: [why] });
    typeInto(field, "ada@example.org");
    expect(toldOf(root)).toEqual({ invalid: null, by: [""] });
  });

  it.each([
    ["no `error`", [], {}, []],
    ["the `error` of another field", [{ kind: "error", field: "name" }], {}, []],
    ["an `error` with an id", [{ ...message, props: { id: "why" } }], {}, [why]],
    ["two", [{ ...message }, { ...message }], {}, [why, why]],
    ["a description of its own", [{ ...message }], { describedby: "hint" }, ["(hint)", why]],
    [
      "the `error` written by hand",
      [{ ...message, props: { id: "why" } }],
      { "aria-describedby": "why" },
      [why],
    ],
  ])("is described by %s", (_what, errors, aria, by) => {
    mount(
      addressed((field) => [field, ...(errors as TileNode[])], { aria }, "nobody"),
      root,
    );
    expect(toldOf(root)).toEqual({ invalid: "true", by });
  });

  it("keeps what the program says of it", () => {
    mount(
      addressed((field) => [field], { aria: { invalid: "false" } }, "nobody"),
      root,
    );
    expect(toldOf(root).invalid).toBe("false");
  });

  it.each(["nobody", "ada@example.com"])("is served with what it says: %s", async (value) => {
    const app = () => addressed((field) => [field, { ...message }], {}, value);
    mount(app(), root);
    const served = document.createElement("div");
    served.innerHTML = (await runtime.renderToString(app())).html;
    // Each view of a page has ids of its own.
    const attrs = (within: ParentNode) =>
      ["invalid", "describedby"].map((name) =>
        control(within, "input")
          .getAttribute(`aria-${name}`)
          ?.replace(/^kumiki\d+/, "kumiki"),
      );
    expect(attrs(served)).toEqual(attrs(root));
  });

  it("is told apart from the same field of other rows", () => {
    const rows = ["a b", "c"];
    mount(
      bareApp({
        slots: {
          names: {
            value: { "a b": "", c: "x" },
            refineFailure: (v, at = []) => {
              const [step] = at;
              const key = typeof step === "object" && "at" in step ? String(step.at) : "";
              const empty = (v as Record<string, string>)[key] === "";
              return empty ? { kind: "nonempty", args: [], path: [...at] as never } : undefined;
            },
          },
        },
        root: () =>
          column(
            ...rows.map((at) =>
              column(
                { kind: "input", bind: "names", bindPath: [{ at }], value: "" },
                { kind: "error", field: "names", path: [{ at }] },
              ),
            ),
          ),
      }),
      root,
    );
    const told = [...root.querySelectorAll("[data-kumiki-tile='column'] > div")].map(toldOf);
    expect(told).toEqual([
      { invalid: "true", by: ["Required"] },
      { invalid: null, by: [""] },
    ]);
  });

  it("is a box that says it on its `<input>`", () => {
    mount(
      bareApp({
        slots: { agreed: { value: false, refine: (v) => v === true } },
        root: () =>
          column(
            { kind: "check", bind: "agreed", checked: false, props: { label: "Agreed" } },
            { kind: "error", field: "agreed" },
          ),
      }),
      root,
    );
    expect(control(root, "[data-kumiki-bind]").tagName).toBe("INPUT");
    expect(toldOf(root)).toEqual({ invalid: "true", by: ["Invalid value"] });
  });
});
