import type { AppShape, MountedApp, TileCtx, TileNode, TileProps } from "@kumikijs/runtime";
import { inputPatchers, inputTiles, mount, textPatchers, textTiles } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { appOf, bareApp, mountApp } from "./helpers/app.ts";
import { defined } from "./helpers/defined.ts";
import { freshRoot } from "./helpers/dom.ts";

const ctx: TileCtx = { render: () => document.createElement("div") };

type Of<K extends TileNode["kind"]> = Extract<TileNode, { kind: K }>;

afterEach(() => {
  document.body.replaceChildren();
});

describe("markdown", () => {
  const md = (text: string): Of<"markdown"> => ({ kind: "markdown", text });
  const paragraphs = (el: HTMLElement): string[] =>
    Array.from(el.querySelectorAll("p"), (p) => p.textContent ?? "");

  it("makes one paragraph per blank-line-separated block and keeps single line breaks", () => {
    const el = defined(textTiles.markdown, "markdown")(md("one\ntwo\n\n three "), ctx);
    expect(paragraphs(el)).toEqual(["one\ntwo", "three"]);
    expect(el.querySelector("p")?.style.whiteSpace).toBe("pre-wrap");
  });

  it("patches paragraphs in place and drops the ones the new text no longer has", () => {
    const before = md("a\n\nb\n\nc");
    const el = defined(textTiles.markdown, "markdown")(before, ctx);
    const first = el.querySelector("p");
    defined(textPatchers.markdown, "markdown patcher")(el, before, md("A"), ctx);
    expect(paragraphs(el)).toEqual(["A"]);
    expect(el.querySelector("p")).toBe(first);
  });
});

describe("form", () => {
  const form = (props: TileProps = {}): Of<"form"> => ({ kind: "form", children: [], props });
  const attrs = (el: HTMLElement): Record<string, string> =>
    Object.fromEntries(
      Array.from(el.attributes, (a) => [a.name, a.value] as const).filter(
        ([name]) => name === "novalidate" || name === "autocomplete",
      ),
    );

  it.each<[string, TileProps, Record<string, string>]>([
    ["no prop", {}, {}],
    ["novalidate=true", { novalidate: true }, { novalidate: "" }],
    ["novalidate=false", { novalidate: false }, {}],
    ["auto-complete", { auto_complete: "off" }, { autocomplete: "off" }],
  ])("given %s, holds the same attributes mounted and patched to", (_, props, expected) => {
    const render = defined(inputTiles.form, "form");
    expect(attrs(render(form(props), ctx))).toEqual(expected);

    for (const before of [form(), form({ novalidate: true, auto_complete: "on" })]) {
      const el = render(before, ctx);
      defined(inputPatchers.form, "form patcher")(el, before, form(props), ctx);
      expect(attrs(el)).toEqual(expected);
    }
  });
});

describe("input", () => {
  type Constraints = Pick<Of<"input">, "min" | "max" | "pattern" | "props">;
  const input = (constraints: Constraints): Of<"input"> => ({
    kind: "input",
    value: "",
    ...constraints,
  });
  const attrs = (el: HTMLElement): Record<string, string> =>
    Object.fromEntries(
      Array.from(el.attributes, (a) => [a.name, a.value] as const).filter(([name]) =>
        ["min", "max", "pattern", "required"].includes(name),
      ),
    );
  const NONE = input({});
  const ALL = input({ min: "0", max: "9", pattern: "[a-z]", props: { required: true } });

  it.each<[string, Constraints, Record<string, string>]>([
    ["none", {}, {}],
    [
      "a number's limits",
      { min: "1", max: "20", props: { required: true } },
      { min: "1", max: "20", required: "" },
    ],
    ["a pattern", { pattern: "[0-9]+" }, { pattern: "[0-9]+" }],
    ["an empty limit", { min: "", props: { required: false } }, {}],
  ])("given %s, holds the same constraints mounted and patched to", (_, given, expected) => {
    const render = defined(inputTiles.input, "input");
    expect(attrs(render(input(given), ctx))).toEqual(expected);

    for (const before of [NONE, ALL]) {
      const el = render(before, ctx);
      defined(inputPatchers.input, "input patcher")(el, before, input(given), ctx);
      expect(attrs(el)).toEqual(expected);
    }
  });
});

describe("select", () => {
  const select = (options: NonNullable<Of<"select">["options"]>, value: unknown): Of<"select"> => ({
    kind: "select",
    options,
    value,
  });
  const labels = (el: HTMLElement): string[] =>
    Array.from((el as HTMLSelectElement).options, (o) => o.textContent ?? "");

  it("relabels and reselects an option whose value stays, keeping its element", () => {
    const before = select(
      [
        { label: "One", value: 1 },
        { label: "Two", value: 2 },
      ],
      1,
    );
    const el = defined(inputTiles.select, "select")(before, ctx) as HTMLSelectElement;
    const second = el.options[1];
    const after = select(
      [
        { label: "One", value: 1 },
        { label: "Deux", value: 2 },
      ],
      2,
    );
    defined(inputPatchers.select, "select patcher")(el, before, after, ctx);
    expect(labels(el)).toEqual(["One", "Deux"]);
    expect(el.options[1]).toBe(second);
    expect(el.selectedIndex).toBe(1);
  });

  it("removes the options the new list no longer has", () => {
    const before = select(
      [
        { label: "One", value: 1 },
        { label: "Two", value: 2 },
        { label: "Three", value: 3 },
      ],
      1,
    );
    const el = defined(inputTiles.select, "select")(before, ctx);
    defined(inputPatchers.select, "select patcher")(
      el,
      before,
      select([{ label: "One", value: 1 }], 1),
      ctx,
    );
    expect(labels(el)).toEqual(["One"]);
  });

  it("reselects a record option written in another field order, keeping each option", () => {
    const sizes = () => [
      { label: "1 x 1", value: { w: 1, h: 1 } },
      { label: "2 x 3", value: { w: 2, h: 3 } },
      { label: "4 x 4", value: { w: 4, h: 4 } },
    ];
    const before = select(sizes(), { w: 1, h: 1 });
    const el = defined(inputTiles.select, "select")(before, ctx) as HTMLSelectElement;
    const kept = Array.from(el.options);
    defined(inputPatchers.select, "select patcher")(
      el,
      before,
      select(sizes(), { h: 3, w: 2 }),
      ctx,
    );
    expect(labels(el).filter((_, i) => el.options[i]?.selected)).toEqual(["2 x 3"]);
    expect(el.options).toHaveLength(kept.length);
    for (const [i, option] of kept.entries()) expect(el.options[i]).toBe(option);
  });
});

describe("radio", () => {
  const radio = (label?: string): Of<"radio"> =>
    label === undefined ? { kind: "radio" } : { kind: "radio", props: { label } };
  const labelOf = (el: HTMLElement): string | undefined =>
    el.querySelector("span")?.textContent ?? undefined;

  it.each([
    ["changes", "Red", "Blue", "Blue"],
    ["gains", undefined, "Blue", "Blue"],
    ["loses", "Red", undefined, undefined],
  ])("%s its label text when patched", (_, from, to, shown) => {
    const before = radio(from);
    const el = defined(inputTiles.radio, "radio")(before, ctx);
    defined(inputPatchers.radio, "radio patcher")(el, before, radio(to), ctx);
    expect(labelOf(el)).toBe(shown);
  });

  it.each<[string, unknown, unknown, string | null]>([
    ["changes", { _tag: "S" }, { _tag: "L" }, "L"],
    ["gains", undefined, "pro", '"pro"'],
    ["loses", { w: 1, h: 1 }, undefined, null],
  ])("%s the key in its value attribute when patched", (_, from, to, shown) => {
    const before: Of<"radio"> = { kind: "radio", group: "g", value: from };
    const el = defined(inputTiles.radio, "radio")(before, ctx);
    const after: Of<"radio"> = { kind: "radio", group: "g", value: to };
    defined(inputPatchers.radio, "radio patcher")(el, before, after, ctx);
    expect(defined(el.querySelector("input"), "radio input").getAttribute("value")).toBe(shown);
  });

  it("writes the value a later pass gave it, not the one it was first rendered with", () => {
    let value: unknown = { _tag: "S" };
    const app = mountApp(
      bareApp({
        slots: { size: { value: { _tag: "M" } } },
        root: () => ({ kind: "radio", group: "size", value, bind: "size" }),
      }),
    );
    value = { _tag: "L" };
    app._rerender?.();
    defined(
      document.body.querySelector<HTMLInputElement>("input[type=radio]"),
      "the radio",
    ).click();
    expect(app.live?.size).toEqual({ _tag: "L" });
  });
});

describe("slider", () => {
  it("moves an unbound slider to the value a pass gives it, though the slider has focus", () => {
    let vol = 10;
    const app = mountApp(appOf(() => ({ kind: "slider", value: vol, min: 0, max: 100 })));
    const slider = defined(
      document.body.querySelector<HTMLInputElement>("input[type='range']"),
      "the slider",
    );
    // The user let go at 80 and a reducer clamped the slot to 50; a slider keeps focus after a drag.
    slider.focus();
    slider.value = "80";
    vol = 50;
    app._rerender?.();
    expect(slider.value).toBe("50");
  });
});

describe("icon", () => {
  const PATH = "M0 0h24v24H0z";

  function iconApp(name: string): MountedApp {
    const app: AppShape = bareApp({
      icons: { known: PATH },
      slots: { name: { value: name }, size: { value: "sm" } },
      root: () => ({ kind: "icon", name: String(app.live?.name), props: { size: app.live?.size } }),
    });
    return mountApp(app);
  }

  it("drops the placeholder text once an unresolved name resolves", () => {
    const app = iconApp("missing");
    const span = defined(document.querySelector("[data-kumiki-tile=icon]"), "icon");
    expect(span.textContent).toBe("[missing]");
    app._setSlot("name", "known");
    expect(span.textContent).toBe("");
    expect(span.querySelector("path")?.getAttribute("d")).toBe(PATH);
  });

  it("resizes the same icon without rebuilding its svg", () => {
    const app = iconApp("known");
    const svg = defined(document.querySelector("svg"), "svg");
    expect(svg.getAttribute("width")).toBe("16px");
    app._setSlot("size", "lg");
    expect(document.querySelector("svg")).toBe(svg);
    expect(svg.getAttribute("width")).toBe("32px");
    expect(svg.getAttribute("height")).toBe("32px");
  });
});

describe("card padding", () => {
  it.each([
    ["applies the default padding when the card names none", undefined, "16px"],
    ["yields to the padding the card asks for", "sm", "8px"],
  ])("%s", (_, pad, padding) => {
    const props = pad === undefined ? {} : { pad };
    const root = freshRoot();
    mount(bareApp({ root: () => ({ kind: "card", children: [], props }) }), root);
    const card = defined(root.querySelector<HTMLElement>("[data-kumiki-tile=card]"), "card");
    expect(card.style.padding).toBe(padding);
  });
});
