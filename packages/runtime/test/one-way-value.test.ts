import type { TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appOf } from "./helpers/app.ts";
import { control, fire, freshRoot, typeInto } from "./helpers/dom.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  root.remove();
});

type Handlers = { onInput?: () => void; onChange?: () => void };

/** Mounts what `tile` draws of the value in hand, and answers a way to render it with another. */
function show<V>(value: V, tile: (value: V) => TileNode): { set: (next: V) => void } {
  let held = value;
  const app = appOf(() => tile(held));
  mount(app, root);
  return {
    set: (next) => {
      held = next;
      app._rerender?.();
    },
  };
}

/** Types `text` over what the field holds, the caret after its `at`-th character. */
function type(el: HTMLInputElement | HTMLTextAreaElement, text: string, at = text.length): void {
  el.focus();
  el.value = text;
  el.setSelectionRange(at, at);
  fire(el, "input");
}

/** Gives the control another value, and leaves it. */
function edited(el: HTMLInputElement, value: string): void {
  el.value = value;
  fire(el, "input");
  fire(el, "change");
}

const boxNode = (kind: "check" | "switch", checked: boolean, props: Handlers): TileNode => ({
  kind,
  checked,
  oneWay: true,
  props,
});

describe("a control with a one-way value shows it again after an event no reducer took up", () => {
  it.each(["check", "switch"] as const)("a %s", (kind) => {
    const onChange = vi.fn();
    show(false, (checked) => boxNode(kind, checked, { onChange }));
    const box = control<HTMLInputElement>(root, "input");
    box.click();
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ checked: true }));
    expect(box.checked).toBe(false);
  });

  it("a radio, and the one of its group that was chosen", () => {
    const onChange = vi.fn();
    show("a", (chosen) => ({
      kind: "row",
      children: ["a", "b", "c"].map(
        (value): TileNode => ({
          kind: "radio",
          group: "g",
          value,
          selected: value === chosen,
          props: { onChange },
        }),
      ),
    }));
    const radios = [...root.querySelectorAll("input")];
    radios[1]?.click();
    expect(onChange).toHaveBeenCalledOnce();
    expect(radios.map((radio) => radio.checked)).toEqual([true, false, false]);
  });

  it("a select", () => {
    const onChange = vi.fn();
    show("b", (value) => ({
      kind: "select",
      value,
      options: ["a", "b"].map((o) => ({ label: o, value: o })),
      props: { onChange },
    }));
    const select = control<HTMLSelectElement>(root, "select");
    select.selectedIndex = 0;
    fire(select, "change");
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ value: "a" }));
    expect(select.selectedIndex).toBe(1);
  });

  it("a slider", () => {
    const onChange = vi.fn();
    show(3, (value) => ({ kind: "slider", value, props: { onChange } }));
    const slider = control<HTMLInputElement>(root, "input");
    slider.value = "7";
    fire(slider, "change");
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ value: 7 }));
    expect(slider.value).toBe("3");
  });

  it.each(["input", "textarea"] as const)("an %s, as it is typed in", (kind) => {
    const onInput = vi.fn();
    show("12", (value) => ({ kind, value, props: { onInput } }));
    const field = control<HTMLInputElement>(root, kind);
    type(field, "12a");
    expect(onInput).toHaveBeenCalledWith(expect.objectContaining({ value: "12a" }));
    expect(field.value).toBe("12");
  });

  it("an editable, as it is typed in", () => {
    const onInput = vi.fn();
    show("12", (text) => ({ kind: "editable", text, oneWay: true, props: { onInput } }));
    const field = control(root, "[contenteditable]");
    field.textContent = "12a";
    fire(field, "input");
    expect(onInput).toHaveBeenCalledWith(expect.objectContaining({ value: "12a" }));
    expect(field.textContent).toBe("12");
  });

  it.each<[string, TileNode, (el: HTMLInputElement) => void, unknown]>([
    ["check", { kind: "check", checked: true, oneWay: true }, (el) => el.click(), true],
    ["slider", { kind: "slider", value: 3 }, (el) => edited(el, "7"), "3"],
    ["input", { kind: "input", value: "a" }, (el) => edited(el, "b"), "a"],
  ])("a %s nothing listens to", (_, node, act, drawn) => {
    show(null, () => node);
    const el = control<HTMLInputElement>(root, "input");
    act(el);
    expect(typeof drawn === "boolean" ? el.checked : el.value).toBe(drawn);
  });

  it("which is the value of the newest render", () => {
    let set: (next: string) => void = () => {};
    const onInput = (): void => set("34");
    ({ set } = show("12", (value) => ({ kind: "input", value, props: { onInput } })));
    const field = control<HTMLInputElement>(root, "input");
    type(field, "12a");
    expect(field.value).toBe("34");
    set("56");
    type(field, "56a");
    expect(field.value).toBe("34");
  });

  it("also when the reducer throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onChange = (): void => {
      throw new Error("refused");
    };
    show(false, (checked) => boxNode("check", checked, { onChange }));
    const box = control<HTMLInputElement>(root, "input");
    const threw = vi.fn((e: Event) => e.preventDefault());
    window.addEventListener("error", threw, { once: true });
    try {
      box.click();
    } catch {
      // happy-dom hands a listener's throw to the caller.
    }
    window.removeEventListener("error", threw);
    expect(box.checked).toBe(false);
  });
});

describe("a control given no value keeps what the user gave it as its tile changes", () => {
  const options = ["a", "b"].map((o) => ({ label: o, value: o }));
  const box = (el: HTMLInputElement): unknown => el.checked;
  const text = (el: HTMLInputElement): unknown => el.value;

  it.each<[string, TileNode, (el: HTMLInputElement) => void, (el: HTMLInputElement) => unknown]>([
    ["an input", { kind: "input" }, (el) => type(el, "typed"), text],
    ["a textarea", { kind: "textarea" }, (el) => type(el, "typed"), text],
    ["a slider", { kind: "slider", max: 9 }, (el) => edited(el, "7"), text],
    ["a check", { kind: "check" }, (el) => el.click(), box],
    ["a switch", { kind: "switch" }, (el) => el.click(), box],
    ["a radio", { kind: "radio", value: "a" }, (el) => el.click(), box],
    ["a select", { kind: "select", options }, (el) => edited(el, '"b"'), text],
    [
      "a select with a placeholder",
      { kind: "select", options, placeholder: "Pick" },
      (el) => edited(el, '"b"'),
      text,
    ],
  ])("%s", (_, node, act, given) => {
    const { set } = show("one", (label) => ({ ...node, props: { aria: { label } } }) as TileNode);
    const el = control<HTMLInputElement>(root, "input, textarea, select");
    const before = given(el);
    act(el);
    const chosen = given(el);
    expect(chosen).not.toBe(before);
    set("two");
    expect(control(root, "[aria-label='two']").contains(el)).toBe(true);
    expect(given(el)).toBe(chosen);
  });

  it("an editable", () => {
    const { set } = show("one", (label) => ({
      kind: "editable",
      props: { aria: { label } },
    }));
    const el = control(root, "[contenteditable]");
    el.textContent = "typed";
    fire(el, "input");
    set("two");
    expect(el.textContent).toBe("typed");
  });

  it("a select, until its options no longer have it", () => {
    const { set } = show(["a", "b"], (values) => ({
      kind: "select",
      placeholder: "Pick",
      options: values.map((o) => ({ label: o, value: o })),
    }));
    const select = control<HTMLSelectElement>(root, "select");
    expect(select.selectedIndex).toBe(0);
    set(["b", "a"]);
    expect(select.selectedIndex).toBe(0);
    select.selectedIndex = 1;
    fire(select, "change");
    set(["a", "b", "c"]);
    expect(select.selectedIndex).toBe(2);
    set(["a", "c"]);
    expect(select.selectedIndex).toBe(0);
  });

  it("and is emptied once its tile stops giving it a value", () => {
    const { set } = show<string | undefined>("held", (value) =>
      value === undefined ? { kind: "input" } : { kind: "input", value },
    );
    set(undefined);
    expect(control<HTMLInputElement>(root, "input").value).toBe("");
  });
});

describe("text that is still being typed is left alone", () => {
  it("until the user leaves a field that no reducer hears each key of", () => {
    const onChange = vi.fn();
    show("milk", (value) => ({ kind: "input", value, props: { onChange } }));
    const field = control<HTMLInputElement>(root, "input");
    type(field, "eggs");
    expect(field.value).toBe("eggs");
    fire(field, "change");
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ value: "eggs" }));
    expect(field.value).toBe("milk");
  });

  it("while it writes the same number another way", () => {
    show("1", (value) => ({ kind: "input", type: "number", value, props: { onInput: () => {} } }));
    const field = control<HTMLInputElement>(root, "input");
    for (const [typed, shown] of [
      ["1.0", "1.0"],
      ["1.05", "1"],
    ] as const) {
      field.value = typed;
      fire(field, "input");
      expect(field.value).toBe(shown);
    }
  });

  it("while a number is emptied to type another", () => {
    show("5", (value) => ({ kind: "input", type: "number", value, props: { onInput: () => {} } }));
    const field = control<HTMLInputElement>(root, "input");
    typeInto(field, "");
    expect(field.value).toBe("");
    fire(field, "blur");
    expect(field.value).toBe("5");
  });

  it.each<[string, (label: string) => TileNode]>([
    ["input", (label) => ({ kind: "input", value: "old", props: { aria: { label } } })],
    ["textarea", (label) => ({ kind: "textarea", value: "old", props: { aria: { label } } })],
    [
      "editable",
      (label) => ({ kind: "editable", text: "old", oneWay: true, props: { aria: { label } } }),
    ],
  ])("as a render changes another prop of an %s", (_, tile) => {
    const { set } = show<string>("one", tile);
    const field = control(root, "[aria-label='one']");
    const text = field instanceof HTMLDivElement ? "textContent" : "value";
    Object.assign(field, { [text]: "typed" });
    fire(field, "input");
    set("two");
    expect(field.getAttribute("aria-label")).toBe("two");
    expect(field).toHaveProperty(text, "typed");
    fire(field, field instanceof HTMLDivElement ? "blur" : "change");
    expect(field).toHaveProperty(text, "old");
  });

  it("but not as the 0 that an emptied number would be", () => {
    show("", (value) => ({ kind: "input", type: "number", value, props: { onInput: () => {} } }));
    const field = control<HTMLInputElement>(root, "input");
    typeInto(field, "0");
    expect(field.value).toBe("");
  });

  it("until the user leaves a date they type part by part", () => {
    const onChange = vi.fn();
    show("2026-03-04", (value) => ({ kind: "input", type: "date", value, props: { onChange } }));
    const field = control<HTMLInputElement>(root, "input");
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
    edited(field, "0002-03-04");
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ value: "0002-03-04" }));
    expect(field.value).toBe("0002-03-04");
    fire(field, "blur");
    expect(field.value).toBe("2026-03-04");
    // Chosen from the calendar, not typed.
    edited(field, "2026-03-05");
    expect(field.value).toBe("2026-03-04");
  });

  it("until an input method has composed the word", () => {
    vi.useFakeTimers();
    show("", (value) => ({ kind: "input", value, props: { onInput: () => {} } }));
    const field = control<HTMLInputElement>(root, "input");
    fire(field, "compositionstart");
    type(field, "に");
    expect(field.value).toBe("に");
    fire(field, "compositionend");
    vi.runAllTimers();
    expect(field.value).toBe("");
  });

  it("as is a word composed in a field that no reducer hears each key of", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    show("", (value) => ({ kind: "input", value, props: { onChange } }));
    const field = control<HTMLInputElement>(root, "input");
    fire(field, "compositionstart");
    type(field, "に");
    fire(field, "compositionend");
    vi.runAllTimers();
    expect(field.value).toBe("に");
    fire(field, "change");
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ value: "に" }));
  });
});

describe("a control that is given no value is the user's own", () => {
  it.each<[string, TileNode, string]>([
    ["check", { kind: "check", props: { onChange: () => {} } }, "input"],
    ["switch", { kind: "switch", props: { onChange: () => {} } }, "input"],
    ["radio", { kind: "radio", props: { onChange: () => {} } }, "input"],
    // As an app compiled before `oneWay` draws a box, whether or not it is given a value.
    ["check with no word on it", { kind: "check", checked: false, props: {} }, "input"],
  ])("a %s", (_, node, selector) => {
    show(null, () => node);
    const box = control<HTMLInputElement>(root, selector);
    box.click();
    expect(box.checked).toBe(true);
  });

  it("an input", () => {
    show(null, () => ({ kind: "input", props: { onInput: () => {} } }));
    const field = control<HTMLInputElement>(root, "input");
    type(field, "mine");
    fire(field, "change");
    expect(field.value).toBe("mine");
  });
});

describe("the caret stays between the characters it was between", () => {
  it.each([
    ["a letter typed in the middle is refused", "123", "12a3", 3, "123", 2],
    ["a letter erased in the middle is put back", "123", "13", 1, "123", 2],
    ["the text is rewritten as it is typed", "ab", "axb", 2, "AXB", 2],
    ["the text after the caret is kept and the one before it grows", "14", "124", 2, "1,24", 3],
    ["what is left is shorter than where it was", "", "abc", 3, "a", 1],
  ])("where %s", (_, before, typed, at, after, caret) => {
    let set: (next: string) => void = () => {};
    const onInput = (): void => set(after);
    ({ set } = show(before, (value) => ({ kind: "input", value, props: { onInput } })));
    const field = control<HTMLInputElement>(root, "input");
    type(field, typed, at);
    expect(field.value).toBe(after);
    expect([field.selectionStart, field.selectionEnd]).toEqual([caret, caret]);
  });

  it.each([
    "input",
    "textarea",
  ] as const)("and what is selected in an %s stays selected", (kind) => {
    const { set } = show("tick 1 of 9", (value) => ({ kind, value }));
    const field = control<HTMLInputElement>(root, kind);
    field.focus();
    const selected = (): string => field.value.slice(...bounds());
    const bounds = (): [number, number] => [field.selectionStart ?? 0, field.selectionEnd ?? 0];
    field.setSelectionRange(0, 11, "backward");
    set("tick 10 of 9");
    expect([selected(), field.selectionDirection]).toEqual(["tick 10 of 9", "backward"]);
    field.setSelectionRange(8, 10);
    set("tick 9 of 9");
    expect(selected()).toBe("of");
  });
});
