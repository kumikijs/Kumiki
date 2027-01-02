import type { MountedApp, Theme, TileNode, TileProps } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot, ownSheet } from "./helpers/dom.ts";

/** Mounts what `render` gives for `n`, which `set` changes, under the theme `picked` names. */
function mounted(
  render: (n: number) => TileNode,
  themes: Record<string, Theme> = {},
): { root: HTMLElement; set: (n: number, picked?: string) => void } {
  const [picked = ""] = Object.keys(themes);
  const app = bareApp({
    slots: { n: { value: 0 }, picked: { value: picked } },
    themes,
    themeName: "picked",
    reducers: [
      {
        name: "set",
        event: { kind: "ui", ev: "click" },
        apply: (_, payload) => ({ slots: payload.$el as Record<string, unknown>, emits: [] }),
      },
    ],
    root: () => render(app.live?.n as number),
  });
  const root = freshRoot();
  const { dispose } = mount(app, root);
  onTestFinished(() => {
    dispose();
    root.remove();
  });
  return {
    root,
    set: (n, to = picked) => (app as MountedApp)._dispatch("set", { n, picked: to }),
  };
}

/** Each rule that styles `el` in a state, its selector less what picks the element, and its values as `el` has them. */
function rulesOf(el: Element | null): string[] {
  const name = el?.getAttribute("data-kumiki-state");
  if (name == null) return [];
  const target = el?.closest<HTMLElement>("[data-kumiki-root]");
  const sheet = (target && ownSheet(target, "states")?.textContent) ?? "";
  const mark = `[data-kumiki-state="${name}"]`;
  return sheet
    .split("\n")
    .flatMap((rule) => (rule.startsWith(mark) ? [rule.slice(mark.length)] : []))
    .map((rule) =>
      rule.replace(/var\((--[\w-]+)\)/g, (_, name) =>
        (el as HTMLElement).style.getPropertyValue(name),
      ),
    );
}

const NODES: Record<string, TileNode> = {
  box: { kind: "box", children: [] },
  text: { kind: "text", text: "a" },
  image: { kind: "image", src: "/a.png" },
  link: { kind: "link", to: "/", text: "a" },
  button: { kind: "button", text: "a" },
  input: { kind: "input", value: "" },
  check: { kind: "check", checked: false },
  radio: { kind: "radio", group: "g", value: "a" },
  switch: { kind: "switch", checked: false },
  details: { kind: "details", open: false, summary: "a", children: [] },
} as Record<string, TileNode>;

const withProps = (kind: string, props: TileProps): TileNode =>
  ({ ...NODES[kind], props }) as TileNode;

describe("a state's rule", () => {
  it.each([
    ["box", "hover", ":hover"],
    ["text", "active", ":active"],
    ["image", "hover", ":hover"],
    ["link", "focus", ":focus"],
    ["button", "focus", ":focus"],
    ["check", "hover", ":hover"],
    ["check", "focus", ":has(:focus)"],
    ["check", "checked", ":has(:checked)"],
    ["switch", "disabled", ":has(:disabled)"],
    ["radio", "selected", ":has(:checked)"],
    ["details", "focus", ":has(> summary:focus)"],
  ])("on a %s in %s waits for %s", (kind, state, when) => {
    const { root } = mounted(() => withProps(kind, { [`:${state}`]: { color: "red" } }));
    expect(rulesOf(root.firstElementChild)).toEqual([`:where(${when}) { color: red !important; }`]);
  });

  it.each([
    "button",
    "input",
  ])("on a %s that is disabled takes back what the theme dims it by", (kind) => {
    const { root } = mounted(() => withProps(kind, { ":disabled": { color: "red" } }));
    expect(rulesOf(root.firstElementChild)).toEqual([
      ":where(:disabled) { --kumiki-dimmed: 1 !important; color: red !important; }",
    ]);
  });

  it("is written for an editable only while it is disabled, which HTML has no state for", () => {
    const { root, set } = mounted((n) => ({
      kind: "editable",
      text: "a",
      props: { disabled: n === 1, readonly: n === 2, ":disabled": { color: "red" } },
    }));
    expect(rulesOf(root.firstElementChild)).toEqual([]);
    set(1);
    expect(rulesOf(root.firstElementChild)).toEqual([":where(*) { color: red !important; }"]);
    set(2);
    expect(rulesOf(root.firstElementChild)).toEqual([]);
  });

  it("follows the others in one order, whatever order they are written in", () => {
    const { root } = mounted(() =>
      withProps("radio", {
        ":disabled": { color: "red" },
        ":active": { color: "red" },
        ":hover": { color: "red" },
        ":focus": { color: "red" },
        ":checked": { color: "red" },
      }),
    );
    expect(rulesOf(root.firstElementChild).map((rule) => rule.split(" {")[0])).toEqual([
      ":where(:has(:checked))",
      ":where(:hover)",
      ":where(:has(:focus))",
      ":where(:active)",
      ":where(:has(:disabled))",
    ]);
  });
});

describe("the declarations of a state", () => {
  const theme = (primary: string) => ({
    colors: { primary },
    spacing: { md: "12px" },
    radius: { md: "6px" },
    shadow: { md: "0 1px 2px black" },
    typography: { size: { lg: "20px" } },
  });

  it("are the shorthands and sizes a tile takes, read by the theme", () => {
    const { root } = mounted(
      () =>
        withProps("button", {
          ":hover": {
            bg: "primary",
            "pad-x": "md",
            radius: "md",
            shadow: "md",
            size: "lg",
            weight: "bold",
            w: 40,
            style: { opacity: "0.5" },
          },
        }),
      { Light: theme("red") },
    );
    const [rule] = rulesOf(root.firstElementChild);
    for (const decl of [
      "background: red",
      "padding-left: 12px",
      "border-radius: 6px",
      "box-shadow: 0 1px 2px black",
      "font-size: 20px",
      "font-weight: 700",
      "width: 40px",
      "opacity: 0.5",
    ]) {
      expect(rule).toContain(`${decl} !important;`);
    }
  });

  it("are read anew once the theme changes", () => {
    const { root, set } = mounted(() => withProps("box", { ":hover": { bg: "primary" } }), {
      Light: theme("red"),
      Dark: theme("blue"),
    });
    expect(rulesOf(root.firstElementChild)).toEqual([
      ":where(:hover) { background: red !important; }",
    ]);
    set(1, "Dark");
    expect(rulesOf(root.firstElementChild)).toEqual([
      ":where(:hover) { background: blue !important; }",
    ]);
  });

  it("follow the block, and leave with it", () => {
    const { root, set } = mounted((n) =>
      withProps("box", n === 2 ? {} : { ":hover": { bg: n === 0 ? "red" : "blue" } }),
    );
    const box = root.firstElementChild;
    set(1);
    expect(root.firstElementChild).toBe(box);
    expect(rulesOf(box)).toEqual([":where(:hover) { background: blue !important; }"]);
    set(2);
    expect(rulesOf(box)).toEqual([]);
  });

  it("undo what the tile has", () => {
    const { root } = mounted(() =>
      withProps("text", {
        strike: true,
        weight: "bold",
        ":hover": { strike: false, weight: "normal" },
      }),
    );
    expect(rulesOf(root.firstElementChild)).toEqual([
      ":where(:hover) { text-decoration: none !important; font-weight: 400 !important; }",
    ]);
  });

  it("undo the emphasis of a text", () => {
    const { root } = mounted(() =>
      withProps("text", {
        bold: true,
        italic: true,
        ":hover": { bold: false, italic: false },
        ":active": { bold: false, weight: "medium" },
      }),
    );
    expect(rulesOf(root.firstElementChild)).toEqual([
      ":where(:hover) { font-weight: 400 !important; font-style: normal !important; }",
      ":where(:active) { font-weight: 400 !important; font-weight: 500 !important; }",
    ]);
  });

  it("cannot reach past their rule", () => {
    const { root } = mounted(() =>
      withProps("box", { ":hover": { bg: "red } body { display: none", color: "red" } }),
    );
    expect(rulesOf(root.firstElementChild)).toEqual([":where(:hover) { color: red !important; }"]);
  });
});

it("tiles whose blocks are of the same properties share one set of rules", () => {
  const { root } = mounted(() => ({
    kind: "row",
    children: [{ bg: "red" }, { color: "red" }, { bg: "blue" }].map((look) =>
      withProps("button", { ":hover": look }),
    ),
  }));
  const names = [...root.querySelectorAll("button")].map((b) => b.dataset.kumikiState);
  expect(new Set(names).size).toBe(2);
  expect(names[0]).toBe(names[2]);
  expect(ownSheet(root, "states")?.textContent?.match(/kumiki-state=/g)).toHaveLength(2);
});

it("a value that changes adds no rule, and leaves with the block that has it", () => {
  const { root, set } = mounted((n) =>
    withProps("box", n === 100 ? {} : { ":hover": { pad: n, style: { color: "inherit" } } }),
  );
  const box = root.firstElementChild as HTMLElement;
  const rules = (): number =>
    ownSheet(root, "states")?.textContent?.match(/kumiki-state=/g)?.length ?? 0;
  for (let n = 0; n < 100; n += 1) set(n);
  expect(rules()).toBe(1);
  expect(rulesOf(box)).toEqual([
    ":where(:hover) { padding: 99px !important; color: inherit !important; }",
  ]);
  set(100);
  expect(box.style.cssText).toBe("");
});

it("an app keeps to the rules of its own style root while another is mounted under its own", () => {
  const under = (bg: string) => {
    const host = freshRoot();
    const shadow = host.attachShadow({ mode: "open" });
    const root = document.createElement("div");
    shadow.appendChild(root);
    const app = bareApp({
      root: () => withProps("button", { ":hover": { bg } }),
    });
    const { dispose } = mount(app, root, { styleRoot: shadow, styleHost: root });
    onTestFinished(() => {
      dispose();
      host.remove();
    });
    const shown = (): string => rulesOf(root.querySelector("button")).join();
    return { rerender: () => (app as MountedApp)._rerender(), shown };
  };
  const [red, blue] = [under("red"), under("blue")];
  for (const { rerender } of [red, blue, red]) {
    rerender();
    expect(red.shown()).toContain("background: red");
    expect(blue.shown()).toContain("background: blue");
  }
});
