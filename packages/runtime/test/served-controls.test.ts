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

/** A reducer that writes `slots` as the app starts. */
const startingWith = (slots: Slots): Partial<AppShape> => ({
  reducers: [lifecycleReducer("app.start", () => ({ slots, emits: [] }))],
});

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
      startingWith({ rows: ["new", "x", "y"] }),
    );
    const root = await visited(app, (served) => typeInto(input(served), "for x"));
    expect(Array.from(root.querySelectorAll("input"), (el) => el.value)).toEqual(["", "", ""]);
  });

  it("keeps an entry over what the start of the app wrote to its slot", async () => {
    const app = pageOf(
      { draft: "" },
      (live) => [{ kind: "input", bind: "draft", value: String(live.draft) }],
      startingWith({ draft: "restored" }),
    );
    await visited(app, (served) => typeInto(input(served), "typed"));
    expect(app.live.draft).toBe("typed");
  });

  it("does not take the text the start of the app wrote to an editable for the visitor's", async () => {
    const app = pageOf(
      { note: "served" },
      (live) => [{ kind: "editable", bind: "note", text: String(live.note) }],
      startingWith({ note: "restored" }),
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
      startingWith({ locked: true }),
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

  it.each<[string, TileNode, (root: HTMLElement) => void]>([
    ["an input", { kind: "input" }, (root) => typeInto(input(root), "typed")],
    [
      "an editable",
      { kind: "editable", text: "" },
      (root) => {
        control(root, "[contenteditable]").textContent = "typed";
      },
    ],
  ])("is not entered in %s the start of the app made read-only", async (_, node, visit) => {
    const app = pageOf(
      { draft: "served", locked: false },
      (live) => [
        {
          ...node,
          [node.kind === "input" ? "value" : "text"]: String(live.draft),
          bind: "draft",
          props: { readonly: live.locked === true },
        } as TileNode,
      ],
      startingWith({ locked: true }),
    );
    await visited(app, visit);
    expect(app.live.draft).toBe("served");
  });

  it("sends nothing to a control that shows the entry already", async () => {
    const onChange = vi.fn();
    const app = pageOf(
      { done: false, note: "" },
      (live) => [
        { kind: "check", checked: live.done === true, props: { onChange } },
        { kind: "input", value: String(live.note), props: { onInput: onChange, onChange } },
      ],
      startingWith({ done: true, note: "same" }),
    );
    const root = await visited(app, (served) => {
      tickBox(input(served, "[type=checkbox]"));
      typeInto(input(served, "[type=text]"), "same");
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(input(root, "[type=checkbox]").checked).toBe(true);
  });

  it.each([
    ["beside", ["promo", "terms"]],
    ["in place of", ["promo"]],
  ])("knows a box by its id where the start shows another %s it", async (_, shown) => {
    const agreed: unknown[] = [];
    const app = pageOf(
      { shown: ["terms"] },
      (live) =>
        (live.shown as string[]).map((id) => ({
          kind: "check",
          checked: false,
          props: { id, el: { id }, onChange: (el) => agreed.push(el.id) },
        })),
      startingWith({ shown }),
    );
    await visited(app, (served) => tickBox(input(served, "#terms")));
    expect(agreed).toEqual(shown.filter((id) => id === "terms"));
  });

  it("sends the change of a control whose value is not typed at once", async () => {
    const onChange = vi.fn();
    const app = pageOf({}, () => [{ kind: "input", type: "date", props: { onChange } }]);
    await visited(app, (served) => {
      input(served).focus();
      typeInto(input(served), "2030-01-02");
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it.each<[string, (field: HTMLInputElement) => void]>([
    [
      "Enter is pressed",
      (field) => field.dispatchEvent(new KeyboardEvent("keypress", { key: "Enter" })),
    ],
    ["its form is submitted", (field) => field.form?.requestSubmit()],
  ])("tells a field still being typed in that it changed as %s, once", async (_, leave) => {
    const heard: string[] = [];
    const app = pageOf({}, () => [
      {
        kind: "form",
        props: { onSubmit: () => heard.push("submit") },
        children: [
          { kind: "input", props: { onChange: (el) => heard.push(`change ${el.value}`) } },
        ],
      },
    ]);
    const root = await visited(app, (served) => {
      input(served).focus();
      typeInto(input(served), "me@x.io");
    });
    leave(input(root));
    expect(heard[0]).toBe("change me@x.io");
    input(root).blur();
    expect(heard.filter((event) => event !== "submit")).toHaveLength(1);
  });

  describe("in an editable", () => {
    const text = (root: ParentNode) => control(root, "[contenteditable]");

    it.each([
      ["whose line breaks the parser rewrites", "a\r\nb", "a\r\nb"],
      ["drawn from a value the client does not have", "of the server", ""],
    ])("is told from the text of one %s", async (_, served, mounted) => {
      const onInput = vi.fn();
      let drawn = served;
      const app = pageOf({}, () => [{ kind: "editable", text: drawn, props: { onInput } }]);
      const root = await visited(
        app,
        (page) => {
          page.innerHTML = page.innerHTML.replaceAll("\r\n", "\n");
          drawn = mounted;
        },
        (started, target) => {
          const handle = mount(started, target, { served: true });
          onTestFinished(() => handle.dispose());
        },
      );
      expect(onInput).not.toHaveBeenCalled();
      expect(text(root).textContent).toBe(mounted);
    });

    it.each([
      ["nothing of one left as it was served, with a line break at its end", "a\n", undefined, []],
      ["a line started in the middle of the text", "onetwo", "one<div>two</div>", ["one\ntwo"]],
    ])("tells %s", async (_, drawn, entered, want) => {
      const heard: unknown[] = [];
      const app = pageOf({}, () => [
        { kind: "editable", text: drawn, props: { onInput: (el) => heard.push(el.value) } },
      ]);
      await visited(app, (served) => {
        if (entered !== undefined) text(served).innerHTML = entered;
      });
      expect(heard).toEqual(want);
    });

    it("keeps the lines, and the caret in the one it was in", async () => {
      const app = pageOf({ memo: "" }, (live) => [
        { kind: "editable", bind: "memo", text: String(live.memo) },
      ]);
      const root = await visited(app, (served) => {
        const el = text(served);
        el.focus();
        el.innerHTML = "one<div>two</div>";
        document.getSelection()?.collapse(el.querySelector("div")?.firstChild ?? null, 2);
      });
      expect(text(root).innerHTML).toBe("one<div>two</div>");
      expect(app.live.memo).toBe("one\ntwo");
      const caret = document.getSelection();
      expect([caret?.focusNode?.textContent, caret?.focusOffset]).toEqual(["two", 2]);
      expect(text(root).contains(caret?.focusNode ?? null)).toBe(true);
    });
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

type Row = { id: string; done: boolean };

describe("the entries of a visitor in several rows", () => {
  /** What a row's box hands its reducer to name the row by, and how the reducer finds the row. */
  const byId = {
    data: (row: Row) => ({ id: row.id }),
    names: (row: Row, _: number, el: Record<string, unknown>) => row.id === el.id,
  };
  const byIndex = {
    data: (_: Row, i: number) => ({ i }),
    names: (_: Row, i: number, el: Record<string, unknown>) => i === el.i,
  };

  it.each([
    { rows: "keyed rows", keyed: true, named: byId, labelled: false, land: ["a", "b", "d"] },
    {
      rows: "keyed rows named by index",
      keyed: true,
      named: byIndex,
      labelled: false,
      land: ["a", "b", "d"],
    },
    { rows: "rows with no key", keyed: false, named: byId, labelled: false, land: ["a", "b", "d"] },
    // Nothing tells where the others went, so they are dropped and land on no other row.
    {
      rows: "labelled rows with no key named by index",
      keyed: false,
      named: byIndex,
      labelled: true,
      land: ["a"],
    },
  ])("land on their own in $rows that the first one moves", async ({
    keyed,
    named,
    labelled,
    land,
  }) => {
    for (const shown of [
      (rows: Row[]) => [...rows].sort((a, b) => Number(a.done) - Number(b.done)),
      (rows: Row[]) => rows.filter((row) => !row.done),
    ]) {
      const app = pageOf(
        { rows: ["a", "b", "c", "d"].map((id) => ({ id, done: false })) },
        (live) =>
          shown(live.rows as Row[]).map((row, i, rows) => ({
            kind: "check",
            checked: row.done,
            ...(keyed ? { key: row.id } : {}),
            props: {
              ...(labelled ? { label: row.id } : {}),
              el: { value: row.done, ...named.data(row, i) },
              onChange: (el) => {
                const ticked = rows.find((other, at) => named.names(other, at, el));
                app._setSlot(
                  "rows",
                  (app.live.rows as Row[]).map((other) =>
                    other.id === ticked?.id ? { ...other, done: !other.done } : other,
                  ),
                );
              },
            },
          })),
      );
      await visited(app, (served) => {
        const boxes = served.querySelectorAll("input");
        for (const at of [0, 1, 3]) tickBox(boxes[at] as HTMLInputElement);
      });
      expect((app.live.rows as Row[]).flatMap((row) => (row.done ? row.id : []))).toEqual(land);
    }
  });

  it("do not undo what an earlier one did to them", async () => {
    const app = pageOf({ all: false, row: false }, (live) => [
      {
        kind: "check",
        checked: live.all === true,
        props: { id: "all", onChange: () => setAll() },
      },
      {
        kind: "check",
        checked: live.row === true,
        props: { onChange: () => app._setSlot("row", !app.live.row) },
      },
    ]);
    const setAll = () => {
      app._setSlot("all", true);
      app._setSlot("row", true);
    };
    await visited(app, (served) => {
      for (const box of served.querySelectorAll("input")) tickBox(box);
    });
    expect(app.live.row).toBe(true);
  });
});

describe("what a visitor entered on a page the app has left", () => {
  /** What the inputs hear in an app of two pages alike, `/` served and its two inputs filled in. */
  const heardAcross = async (overrides: Partial<AppShape>, onHeard = (_: MountedApp) => {}) => {
    const heard: string[] = [];
    const page = (pattern: string): TileNode => ({
      kind: "column",
      children: ["first", "second"].map((name) => ({
        kind: "input",
        props: {
          onInput: (el) => {
            heard.push(`${pattern} ${name} ${el.value}`);
            onHeard(app as MountedApp);
          },
        },
      })),
    });
    const app: AppShape = bareApp({
      caps: ["nav.push"],
      routes: ["/", "/home"].map((pattern) => ({ pattern, tile: () => page(pattern) })),
      ...overrides,
    });
    const { html } = await renderToString(app, { route: "/" });
    Reflect.deleteProperty(app, "live");
    const root = freshRoot();
    root.innerHTML = html;
    for (const field of root.querySelectorAll("input")) typeInto(field, "me");
    const handle = mount(app, root, { served: true, router: "memory", initialPath: "/" });
    onTestFinished(() => handle.dispose());
    return heard;
  };

  const navigating = (path: string) =>
    lifecycleReducer("app.start", () => ({
      slots: {},
      emits: [{ effect: "navigate", args: [{ path }] }],
    }));

  it("goes with it, as the start of the app moves on", async () => {
    const start = navigating("/home");
    expect(await heardAcross({ reducers: [start] })).toEqual([]);
  });

  it("goes with it, as another entry moves on", async () => {
    const heard = await heardAcross({}, (app) => app._navigate("/home"));
    expect(heard).toEqual(["/ first me"]);
  });

  it("is kept as the start of the app writes to the query alone", async () => {
    const start = navigating("/?tab=2");
    expect(await heardAcross({ reducers: [start] })).toEqual(["/ first me", "/ second me"]);
  });
});

describe("what a browser does to a served page on its own", () => {
  const served = async (...nodes: TileNode[]) => {
    const { html } = await renderToString(pageOf({}, () => nodes));
    const root = freshRoot();
    root.innerHTML = html;
    return root;
  };

  it("does not put back by position what a control with no name held", async () => {
    const root = await served(
      { kind: "input" },
      { kind: "input", props: { auto_complete: "email" } },
      { kind: "textarea" },
      { kind: "check", checked: false },
      { kind: "switch", checked: false },
      { kind: "slider" },
      { kind: "select", options: [] },
      { kind: "radio", value: 1 },
      { kind: "radio", value: 1, group: "g" },
    );
    const controls = [...root.querySelectorAll("input, textarea, select")];
    expect(controls.map((el) => el.getAttribute("autocomplete"))).toEqual([
      "off",
      "email",
      ...Array(6).fill("off"),
      null,
    ]);
  });

  it("clears the radio chosen before of those with one bind", async () => {
    const [first, second, other] = (
      await served(
        { kind: "radio", bind: "size", value: "s" },
        { kind: "radio", bind: "size", value: "l" },
        { kind: "radio", bind: "rows", bindPath: [{ at: 0 }, "size"], value: "s" },
      )
    ).querySelectorAll("input");
    expect(first?.name).toBe(second?.name);
    expect(first?.name).not.toBe("");
    expect(other?.name).not.toBe(first?.name);
  });

  // Safari puts the state of a textarea and a select back by position, `autocomplete="off"` or not.
  it.each([
    ["back_forward", [["one"], ["", ""]]],
    ["reload", [["one"], ["one", ""]]],
  ])("does not have a textarea's text taken for the visitor's after a %s", async (type, want) => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { type } as PerformanceNavigationTiming,
    ]);
    onTestFinished(() => void vi.restoreAllMocks());
    const texts = [];
    for (const rows of [1, 2]) {
      const app = pageOf({}, () => Array.from({ length: rows }, () => ({ kind: "textarea" })));
      const root = await visited(app, (page) => typeInto(control(page, "textarea"), "one"));
      texts.push(Array.from(root.querySelectorAll("textarea"), (el) => el.value));
    }
    expect(texts).toEqual(want);
  });
});
