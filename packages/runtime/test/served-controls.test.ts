import type { AppShape, MountedApp, MountOptions, TileNode } from "@kumikijs/runtime";
import { hydrate, mount, renderToString } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { control, fire, freshRoot, tickBox, typeInto } from "./helpers/dom.ts";

afterEach(() => document.body.replaceChildren());

type Slots = Record<string, unknown>;

/** An app over `initial` whose page is a column of what `draw` makes of its slots. */
function pageOf(
  initial: Slots,
  draw: (live: Slots) => TileNode[],
  overrides: Partial<AppShape> = {},
): MountedApp {
  const app = bareApp({
    slots: Object.fromEntries(
      Object.entries(initial).map(([name, value]) => [name, { value, volatile: false }]),
    ),
    root: () => ({ kind: "column", children: draw(app.live) }),
    ...overrides,
  }) as MountedApp;
  return app;
}

type Start = (app: AppShape, root: HTMLElement, options?: MountOptions) => void;

/** `app` served into the page, `visit` made of it, and the script started over it at last. */
async function visited(
  app: MountedApp,
  visit: (root: HTMLElement) => void,
  start?: Start,
): Promise<HTMLElement> {
  const rendered = await renderToString(app);
  Reflect.deleteProperty(app, "live");
  const root = freshRoot();
  root.innerHTML = rendered.html;
  visit(root);
  if (start) start(app, root);
  else {
    const handle = hydrate(app, root, rendered);
    onTestFinished(() => handle.dispose());
  }
  return root;
}

const input = (root: ParentNode, selector = "input") => control<HTMLInputElement>(root, selector);

const letters = [
  { label: "A", value: "a" },
  { label: "B", value: { _tag: "Bee" } },
];

type Case = {
  control: string;
  held: unknown;
  draw: (held: unknown) => TileNode[];
  visit: (root: HTMLElement) => void;
  becomes: unknown;
  shows: (root: HTMLElement) => unknown;
  shown: unknown;
};

const cases: Case[] = [
  {
    control: "an input",
    held: "",
    draw: (held) => [{ kind: "input", bind: "held", value: String(held) }],
    visit: (root) => typeInto(input(root), "hello wor"),
    becomes: "hello wor",
    shows: (root) => input(root).value,
    shown: "hello wor",
  },
  {
    control: "a textarea",
    held: "served",
    draw: (held) => [{ kind: "textarea", bind: "held", value: String(held) }],
    visit: (root) => typeInto(control<HTMLTextAreaElement>(root, "textarea"), "served\nand more"),
    becomes: "served\nand more",
    shows: (root) => control<HTMLTextAreaElement>(root, "textarea").value,
    shown: "served\nand more",
  },
  {
    control: "a check",
    held: false,
    draw: (held) => [{ kind: "check", bind: "held", checked: held === true }],
    visit: (root) => tickBox(input(root)),
    becomes: true,
    shows: (root) => input(root).checked,
    shown: true,
  },
  {
    control: "a switch turned off",
    held: true,
    draw: (held) => [{ kind: "switch", bind: "held", checked: held === true }],
    visit: (root) => {
      input(root).checked = false;
    },
    becomes: false,
    shows: (root) => input(root).checked,
    shown: false,
  },
  {
    control: "a radio",
    held: "a",
    draw: (held) =>
      letters.map(({ value }) => ({
        kind: "radio",
        group: "letters",
        bind: "held",
        value,
        selected: JSON.stringify(value) === JSON.stringify(held),
      })),
    visit: (root) => {
      const [, bee] = root.querySelectorAll("input");
      if (bee) tickBox(bee);
    },
    becomes: { _tag: "Bee" },
    shows: (root) => Array.from(root.querySelectorAll("input"), (radio) => radio.checked),
    shown: [false, true],
  },
  {
    control: "a select",
    held: "a",
    draw: (held) => [{ kind: "select", bind: "held", value: held, options: letters }],
    visit: (root) => {
      control<HTMLSelectElement>(root, "select").selectedIndex = 1;
    },
    becomes: { _tag: "Bee" },
    shows: (root) => control<HTMLSelectElement>(root, "select").selectedIndex,
    shown: 1,
  },
  {
    control: "a slider",
    held: 5,
    draw: (held) => [{ kind: "slider", bind: "held", value: Number(held), min: 0, max: 10 }],
    visit: (root) => {
      input(root).value = "7";
    },
    becomes: 7,
    shows: (root) => input(root).value,
    shown: "7",
  },
  {
    control: "an editable",
    held: "served",
    draw: (held) => [{ kind: "editable", bind: "held", text: String(held) }],
    visit: (root) => {
      control(root, "[contenteditable]").textContent = "served, then typed";
    },
    becomes: "served, then typed",
    shows: (root) => control(root, "[contenteditable]").textContent,
    shown: "served, then typed",
  },
];

describe("a served control the visitor changed before the script started", () => {
  it.each(
    cases,
  )("$control keeps the change and writes it to the slot it is bound to", async (c) => {
    const app = pageOf({ held: c.held }, (live) => c.draw(live.held));
    const root = await visited(app, c.visit);
    expect(app.live.held).toEqual(c.becomes);
    expect(c.shows(root)).toEqual(c.shown);
  });

  it.each(cases)("$control left alone writes nothing", async (c) => {
    const onChange = vi.fn();
    const app = pageOf({ held: c.held }, (live) =>
      c.draw(live.held).map((node) => ({ ...node, props: { onChange, onInput: onChange } })),
    );
    const root = await visited(app, () => {});
    expect(app.live.held).toEqual(c.held);
    expect(onChange).not.toHaveBeenCalled();
    expect(root.childElementCount).toBe(1);
  });

  it("holds the text to the slot's type, as text typed later is", async () => {
    const app = pageOf({ age: 3 }, (live) => [
      {
        kind: "input",
        bind: "age",
        value: String(live.age),
        parse: {
          as: "Int",
          read: (text) =>
            /^\d+$/.test(text) ? { _tag: "Some", _0: Number(text) } : { _tag: "None" },
        },
      },
    ]);
    const root = await visited(app, (served) => typeInto(input(served), "42"));
    expect(app.live.age).toBe(42);
    expect(input(root).value).toBe("42");
  });

  it("does not write a value the slot refuses", async () => {
    const app = pageOf({ code: "ab" }, (live) => [
      { kind: "input", bind: "code", value: String(live.code) },
    ]);
    const slot = app.slots.code;
    if (slot) slot.refine = (value) => String(value).length < 4;
    await visited(app, (root) => typeInto(input(root), "too long"));
    expect(app.live.code).toBe("ab");
  });

  it("runs the reducers an unbound control hands its events to", async () => {
    const heard: unknown[] = [];
    const app = pageOf({}, () => [
      {
        kind: "input",
        props: {
          onInput: (el) => heard.push(["input", el.value]),
          onChange: (el) => heard.push(["change", el.value]),
        },
      },
      {
        kind: "check",
        checked: false,
        own: true,
        props: { onChange: (el) => heard.push(["check", el.checked]) },
      },
    ]);
    const root = await visited(app, (served) => {
      typeInto(input(served), "note");
      tickBox(input(served, "[type=checkbox]"));
    });
    expect(heard).toEqual([
      ["input", "note"],
      ["change", "note"],
      ["check", true],
    ]);
    expect(input(root).value).toBe("note");
    expect(input(root, "[type=checkbox]").checked).toBe(true);
  });

  it("tells a field still being typed in that it changed only when it is left", async () => {
    const onChange = vi.fn();
    const app = pageOf({}, () => [{ kind: "input", props: { onChange } }]);
    const root = await visited(app, (served) => {
      input(served).focus();
      typeInto(input(served), "half a wor");
    });
    expect(onChange).not.toHaveBeenCalled();
    input(root).blur();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({ value: "half a wor" });
  });

  it.each([
    ["an input", { kind: "input", bind: "draft", value: "" }],
    ["a textarea", { kind: "textarea", bind: "draft", value: "" }],
    ["an unbound input", { kind: "input" }],
  ] satisfies [
    string,
    TileNode,
  ][])("leaves the focus and the caret of %s where they were", async (_, node) => {
    const app = pageOf({ draft: "" }, (live) => [
      { kind: "input", bind: "other", value: "" },
      "bind" in node ? { ...node, value: String(live.draft) } : node,
    ]);
    const second = (root: HTMLElement) =>
      root.querySelectorAll<HTMLInputElement>("input, textarea")[1];
    const root = await visited(app, (served) => {
      const field = second(served);
      field?.focus();
      if (field) typeInto(field, "hello wor");
      field?.setSelectionRange(2, 5);
    });
    const field = second(root);
    expect(document.activeElement).toBe(field);
    expect([field?.selectionStart, field?.selectionEnd]).toEqual([2, 5]);
  });

  it("does not take the focus back from where the start of the app put it", async () => {
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    const app = pageOf(
      { draft: "" },
      (live) => [{ kind: "input", bind: "draft", value: String(live.draft) }],
      {
        reducers: [
          lifecycleReducer("app.start", () => {
            elsewhere.focus();
            return { slots: {}, emits: [] };
          }),
        ],
      },
    );
    const root = await visited(app, (served) => {
      input(served).focus();
      typeInto(input(served), "typed");
    });
    expect(document.activeElement).toBe(elsewhere);
    expect(input(root).value).toBe("typed");
  });

  it("tells apart the controls of rows that are written alike", async () => {
    const rows = ["x", "y", "z"];
    const app = pageOf({}, () => rows.map(() => ({ kind: "input" })));
    const root = await visited(app, (served) => {
      const second = served.querySelectorAll("input")[1];
      if (second) typeInto(second, "for y");
    });
    expect(Array.from(root.querySelectorAll("input"), (el) => el.value)).toEqual(["", "for y", ""]);
  });

  it("gives an entry to no control when it cannot tell which one took its place", async () => {
    const app = pageOf(
      { rows: ["x", "y"] },
      (live) => (live.rows as string[]).map(() => ({ kind: "input" })),
      {
        reducers: [
          lifecycleReducer("app.start", () => ({ slots: { rows: ["new", "x", "y"] }, emits: [] })),
        ],
      },
    );
    const root = await visited(app, (served) => typeInto(input(served), "for x"));
    expect(Array.from(root.querySelectorAll("input"), (el) => el.value)).toEqual(["", "", ""]);
  });

  it("keeps an entry over what the start of the app wrote to its slot", async () => {
    const app = pageOf(
      { draft: "" },
      (live) => [{ kind: "input", bind: "draft", value: String(live.draft) }],
      {
        reducers: [
          lifecycleReducer("app.start", () => ({ slots: { draft: "restored" }, emits: [] })),
        ],
      },
    );
    await visited(app, (served) => typeInto(input(served), "typed"));
    expect(app.live.draft).toBe("typed");
  });

  it("does not take the text the start of the app wrote to an editable for the visitor's", async () => {
    const app = pageOf(
      { note: "served" },
      (live) => [{ kind: "editable", bind: "note", text: String(live.note) }],
      {
        reducers: [
          lifecycleReducer("app.start", () => ({ slots: { note: "restored" }, emits: [] })),
        ],
      },
    );
    const root = await visited(app, () => {});
    expect(app.live.note).toBe("restored");
    expect(control(root, "[contenteditable]").textContent).toBe("restored");
  });

  it("enters nothing in a control the start of the app disabled", async () => {
    const app = pageOf(
      { draft: "", locked: false },
      (live) => [
        {
          kind: "input",
          bind: "draft",
          value: String(live.draft),
          props: { disabled: live.locked === true },
        },
      ],
      { reducers: [lifecycleReducer("app.start", () => ({ slots: { locked: true }, emits: [] }))] },
    );
    const root = await visited(app, (served) => typeInto(input(served), "typed"));
    expect(app.live.draft).toBe("");
    expect(input(root).value).toBe("");
  });

  it.each([
    ["min and max", { min: 0, max: 10, value: 50 }],
    ["step", { min: 0, max: 10, step: 2, value: 5 }],
  ])("does not take a slider its %s moved for one the visitor moved", async (_, scale) => {
    const app = pageOf({ held: scale.value }, () => [{ kind: "slider", bind: "held", ...scale }]);
    await visited(app, () => {});
    expect(app.live.held).toBe(scale.value);
  });

  it("keeps the entry when the app starts cold over the served markup", async () => {
    const app = pageOf({ draft: "" }, (live) => [
      { kind: "input", bind: "draft", value: String(live.draft) },
    ]);
    const root = await visited(
      app,
      (served) => typeInto(input(served), "typed"),
      (started, target) => {
        const handle = mount(started, target, { served: true });
        onTestFinished(() => handle.dispose());
      },
    );
    expect(app.live.draft).toBe("typed");
    expect(input(root).value).toBe("typed");
  });

  it("keeps the entry in the served markup a running app is given as another view", async () => {
    const app = pageOf({ draft: "" }, (live) => [
      { kind: "input", bind: "draft", value: String(live.draft) },
    ]);
    const { html } = await renderToString(app);
    Reflect.deleteProperty(app, "live");
    const first = freshRoot();
    const running = mount(app, first);
    onTestFinished(() => running.dispose());
    const second = freshRoot();
    second.innerHTML = html;
    typeInto(input(second), "typed");
    const view = mount(app, second, { served: true });
    onTestFinished(() => view.dispose());
    expect(app.live.draft).toBe("typed");
    expect(input(first).value).toBe("typed");
  });

  it("records the write in an episode of its own, after those that start the app", async () => {
    const app = pageOf({ draft: "" }, (live) => [
      { kind: "input", bind: "draft", value: String(live.draft) },
    ]);
    const rendered = await renderToString(app);
    Reflect.deleteProperty(app, "live");
    const root = freshRoot();
    root.innerHTML = rendered.html;
    typeInto(input(root), "typed");
    const { createEpisodeLogger } = await import("@kumikijs/runtime");
    const handle = hydrate(app, root, rendered, { episodeLogger: createEpisodeLogger() });
    fire(input(root), "blur");
    handle.dispose();
    const kinds = handle.episodes().map((episode) => episode.trigger.kind);
    expect(kinds[0]).toBe("ssr.hydrate");
    expect(kinds).toHaveLength(2);
  });
});
