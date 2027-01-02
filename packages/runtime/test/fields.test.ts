import type { AppShape, MountedApp, TileNode } from "@kumikijs/runtime";
import * as runtime from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appOf, bareApp } from "./helpers/app.ts";
import { control, fire, freshRoot, typeInto } from "./helpers/dom.ts";

let root: HTMLElement;
type MountHandle = ReturnType<typeof runtime.mount>;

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
  const message: TileNode = { kind: "error", field: "email", when: "always" };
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
    fire(control(root, "input"), "change");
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
          ?.replace(/^kumiki.*?(?=-error-)/, "kumiki"),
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
                { kind: "error", field: "names", path: [{ at }], when: "always" },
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
            { kind: "error", field: "agreed", when: "always" },
          ),
      }),
      root,
    );
    expect(control(root, "[data-kumiki-bind]").tagName).toBe("INPUT");
    expect(toldOf(root)).toEqual({ invalid: "true", by: ["Invalid value"] });
  });
});

describe("the reason a field is refused", () => {
  type Draft = { name: string; email: string };
  const CONDITIONS = { name: /./, email: EMAIL };
  const KINDS = { name: "nonempty", email: "email" };

  const field = (name: keyof Draft, draft: Draft): TileNode => ({
    kind: "input",
    bind: "draft",
    bindPath: [name],
    value: draft[name],
    props: { id: name },
  });
  const why = (...path: string[]): TileNode => ({ kind: "error", field: "draft", path });
  const form = (...children: TileNode[]): TileNode => ({
    kind: "form",
    children,
    props: { onSubmit: () => {} },
  });

  /** An app whose slot `draft` takes a name that is not empty and an address. */
  function drafting(
    tiles: (draft: Draft) => TileNode,
    value: Draft = { name: "", email: "" },
  ): MountedApp {
    const writes = (name: string, draft: (now: Draft) => Draft, ...paths: string[][]) => ({
      name,
      event: { kind: "ui", ev: "click" } as const,
      apply: (slots: Record<string, unknown>) => ({
        slots: { draft: draft(slots.draft as Draft) },
        emits: [],
        written: paths.map((path) => ({ slot: "draft", path })),
      }),
    });
    const app = bareApp({
      slots: {
        draft: {
          value,
          refineFailure: (v, at = [], initial) => {
            const draft = v as Draft;
            const failing = (["name", "email"] as const).find(
              (name) =>
                (at.length === 0 || at[0] === name) &&
                !CONDITIONS[name].test(draft[name]) &&
                draft[name] !== (initial as Draft | undefined)?.[name],
            );
            return failing && { kind: KINDS[failing], args: [], path: [failing] };
          },
        },
      },
      reducers: [
        writes("clear", () => ({ name: "", email: "" }), []),
        writes("clearName", (now) => ({ ...now, name: "" }), ["name"]),
        writes("clearNameInAll", (now) => ({ ...now, name: "" }), []),
        writes("rename", (now) => ({ ...now, name: "Ada" }), ["name"]),
      ],
      root: () => tiles((app.live?.draft as Draft | undefined) ?? value),
    });
    mount(app, root);
    return app as MountedApp;
  }

  const both = (draft: Draft) =>
    form(field("name", draft), why("name"), field("email", draft), why("email"));

  const reasons = () =>
    [...root.querySelectorAll("[data-kumiki-tile='error']")].map((el) => el.textContent);
  const input = (id: string) => control<HTMLInputElement>(root, `#${id}`);
  /** What a browser sends as its user leaves a field they have typed in. */
  const leave = (id: string) => {
    fire(input(id), "change");
    fire(input(id), "focusout");
  };

  it("waits until its user has typed in the field and left it", () => {
    drafting(both);
    expect(reasons()).toEqual(["", ""]);
    fire(input("name"), "focusout");
    expect(reasons()).toEqual(["", ""]);
    typeInto(input("email"), "ada@");
    expect(reasons()).toEqual(["", ""]);
    expect(input("email").hasAttribute("aria-invalid")).toBe(false);
    leave("email");
    expect(reasons()).toEqual(["", "Invalid email format"]);
    expect(input("email").getAttribute("aria-invalid")).toBe("true");
    expect(input("name").hasAttribute("aria-invalid")).toBe(false);
  });

  it("is told of a field that sends no `change`, and waits for nothing the second time", () => {
    drafting(both);
    typeInto(input("email"), "ada@");
    fire(input("email"), "focusout");
    expect(reasons()).toEqual(["", "Invalid email format"]);
    typeInto(input("email"), "ada@example.com");
    expect(reasons()).toEqual(["", ""]);
    typeInto(input("email"), "ada@example");
    expect(reasons()).toEqual(["", "Invalid email format"]);
  });

  it("is told of a field emptied to what it started with", () => {
    drafting(both);
    typeInto(input("name"), "A");
    typeInto(input("name"), "");
    leave("name");
    expect(reasons()).toEqual(["Required", ""]);
  });

  it("is not told as the window the page is in is left", () => {
    drafting(both);
    const email = input("email");
    email.focus();
    typeInto(email, "ada@");
    fire(email, "focusout");
    expect(reasons()).toEqual(["", ""]);
  });

  it("is told of every field of a form that is held back, whose first one has the focus", () => {
    drafting(both, { name: "Ada", email: "" });
    input("name").focus();
    fire(control(root, "form"), "submit");
    expect(reasons()).toEqual(["", "Invalid email format"]);
    expect(document.activeElement).toBe(input("email"));
  });

  it("is told of every field of a form the browser holds back, and of no other", () => {
    drafting((draft) =>
      column(form(field("name", draft), why("name")), field("email", draft), why("email")),
    );
    input("name").dispatchEvent(new Event("invalid", { cancelable: true }));
    expect(reasons()).toEqual(["Required", ""]);
  });

  it.each([
    "clear",
    "clearName",
    "clearNameInAll",
  ])("waits again once a reducer has put back what the field started with: %s", (reducer) => {
    const app = drafting(both);
    typeInto(input("name"), "Ada");
    leave("name");
    app._dispatch(reducer, {});
    expect(reasons()).toEqual(["", ""]);
    fire(control(root, "form"), "submit");
    expect(reasons()).toEqual(["Required", "Invalid email format"]);
  });

  it("waits again once a reducer has cleared a form nobody filled in", () => {
    const app = drafting(both);
    fire(control(root, "form"), "submit");
    app._dispatch("clear", {});
    expect(reasons()).toEqual(["", ""]);
  });

  it("waits again once a reducer has cleared what the slot refused", () => {
    const app = drafting(both);
    typeInto(input("email"), "ada@");
    leave("email");
    app._dispatch("clearNameInAll", {});
    expect([input("email").value, ...reasons()]).toEqual(["", "", ""]);
  });

  it("stays as a reducer writes another field", () => {
    const app = drafting(both);
    fire(control(root, "form"), "submit");
    app._dispatch("rename", {});
    expect(reasons()).toEqual(["", "Invalid email format"]);
  });

  it("waits for a user that a reducer took the text from as they typed it", () => {
    const app = drafting(both);
    typeInto(input("name"), "Ada");
    app._dispatch("clear", {});
    fire(input("name"), "focusout");
    expect(reasons()).toEqual(["", ""]);
  });

  it("waits again where the field has been off the page", () => {
    const app = drafting((draft) =>
      draft.name === "Ada" ? { kind: "text", text: "Hello" } : both(draft),
    );
    fire(control(root, "form"), "submit");
    expect(reasons()).toEqual(["Required", "Invalid email format"]);
    app._dispatch("rename", {});
    app._dispatch("clearName", {});
    expect(reasons()).toEqual(["", ""]);
  });

  it("does not move a button as the pointer is on it", async () => {
    drafting(both);
    typeInto(input("email"), "ada@");
    fire(control(root, "form"), "pointerdown");
    leave("email");
    expect(reasons()).toEqual(["", ""]);
    window.dispatchEvent(new Event("pointerup"));
    expect(reasons()).toEqual(["", ""]);
    await vi.waitFor(() => expect(reasons()).toEqual(["", "Invalid email format"]));
  });

  it("is told of a choice from a list that the pointer came up in", () => {
    drafting(both);
    input("email").focus();
    typeInto(input("email"), "ada@");
    fire(input("email"), "pointerdown");
    fire(input("email"), "change");
    expect(reasons()).toEqual(["", "Invalid email format"]);
  });

  it("is told of a field left by the keyboard after a press the page saw no end of", async () => {
    drafting(both);
    typeInto(input("email"), "ada@");
    fire(control(root, "form"), "pointerdown");
    const presses = (key: string, repeat = false) =>
      input("email").dispatchEvent(new KeyboardEvent("keydown", { key, repeat, bubbles: true }));
    // One held since before the press repeats while the pointer is still down.
    presses("Shift", true);
    leave("email");
    await new Promise((resolve) => setTimeout(resolve));
    expect(reasons()).toEqual(["", ""]);
    presses("Tab");
    await vi.waitFor(() => expect(reasons()).toEqual(["", "Invalid email format"]));
  });

  it.each<[string, (draft: Draft) => TileNode, string[]]>([
    ["what no control is bound to", () => why("name"), ["Required"]],
    [
      "what the program says to always tell",
      (draft) => form(field("name", draft), { ...why("name"), when: "always" } as TileNode),
      ["Required"],
    ],
    ["what the submit of its form tells", () => form(why("name")), [""]],
    ["a control that is bound around it", () => column(whole(), why("name")), [""]],
  ])("is told at once of what nobody is waited for, and is served with that: %s", async (_, tiles, told) => {
    const app = drafting(tiles);
    expect(reasons()).toEqual(told);
    const served = document.createElement("div");
    served.innerHTML = (await runtime.renderToString({ ...app })).html;
    const errors = [...served.querySelectorAll("[data-kumiki-tile='error']")];
    expect(errors.map((el) => el.textContent)).toEqual(told);
  });

  const whole = (): TileNode => ({
    kind: "select",
    bind: "draft",
    value: undefined,
    options: [],
    props: { id: "whole" },
  });

  it("is told in an `error` of the whole by the parts its user is through with", () => {
    drafting((draft) => form(field("name", draft), field("email", draft), why()));
    typeInto(input("email"), "ada@");
    leave("email");
    expect(reasons()).toEqual(["Invalid email format"]);
    fire(control(root, "form"), "submit");
    expect(reasons()).toEqual(["Required"]);
  });

  it("is that of the first field on the page in an `error` of the whole", () => {
    drafting((draft) => form(field("email", draft), field("name", draft), why()));
    fire(control(root, "form"), "submit");
    expect(reasons()).toEqual(["Invalid email format"]);
  });
});
