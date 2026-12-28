import type { AppShape } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appOf } from "./helpers/app.ts";
import { control, fire, freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

const mounted = (text: string, onInput: (el: Record<string, unknown>) => void = () => {}) => {
  const app: AppShape = appOf(() => ({ kind: "editable", text, props: { onInput } }));
  mount(app, root);
  return control(root, "[data-kumiki-tile='editable']");
};

// Each is what one of Chromium, Firefox and Safari holds once the text has been typed, in
// `plaintext-only` first and then in a region that edits rich text.
it.each([
  ["", "<br>"],
  ["a", "a\n"],
  ["a", "a<br>"],
  ["a\n", "a\n\n"],
  ["a\n", "a\n<br>"],
  ["\n", "\n\n"],
  ["\n", "\n<br>"],
  ["a\n\nb", "a\n\nb"],
  ["a\n", "a<div><br></div>"],
  ["a\n", "<div>a</div><div><br></div>"],
  ["\n", "<div><br></div><div><br></div>"],
  ["a\nb\n\n", "a<div>b</div><div><br></div><div><br></div>"],
  ["a\n\nb", "<div>a</div><div><br></div><div>b</div>"],
  ["a bold b", "a <b>bold</b> b"],
])("writes back %j for %j", (text, html) => {
  const onInput = vi.fn();
  const field = mounted("was", onInput);
  field.innerHTML = html;
  fire(field, "input");
  expect(onInput).toHaveBeenCalledWith(expect.objectContaining({ value: text }));
});

it.each(["", "a", "a\n", "\n", "a\n\n", "a\nb"])("reads back %j as it drew it", (text) => {
  const onInput = vi.fn();
  fire(mounted(text, onInput), "input");
  expect(onInput).toHaveBeenCalledWith(expect.objectContaining({ value: text }));
});

it("edits as rich text where the browser has no plain-text region", () => {
  const known = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "contentEditable");
  vi.spyOn(HTMLElement.prototype, "contentEditable", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    const mode: string = known?.get?.call(this);
    return mode === "plaintext-only" ? "inherit" : mode;
  });
  expect(mounted("a").getAttribute("contenteditable")).toBe("true");
});
