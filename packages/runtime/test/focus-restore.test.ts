import type { TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appOf } from "./helpers/app.ts";
import { defined } from "./helpers/defined.ts";
import { freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  root.remove();
});

type Input = Extract<TileNode, { kind: "input" }>;

const input = (
  fields: Omit<Input, "kind"> & Pick<TileNode, "key" | "place" | "row">,
): TileNode => ({
  kind: "input",
  ...fields,
});
const at = (index: unknown, field = "title") => ({
  bind: "rows",
  bindPath: [{ at: index }, field],
});
const column = (...children: TileNode[]): TileNode => ({ kind: "column", children });

/** A fieldset of three inputs with neither a bind nor an id, as a `ui.input`-driven form compiles. */
const form = (legend: string): TileNode => ({
  kind: "fieldset",
  props: { legend },
  children: [input({ value: "a" }), input({ value: "b" }), input({ value: "c" })],
});

/** Mounts `before`, focuses the input that holds `held`, and draws `after` over it. */
function redraw(before: TileNode, held: string, after: TileNode): { was: HTMLInputElement } {
  let tree = before;
  const app = appOf(() => tree);
  mount(app, root);
  const was = defined(inputHolding(held), `the input that holds "${held}"`);
  was.focus();
  was.setSelectionRange(1, 1);
  tree = after;
  app._rerender?.();
  return { was };
}

const inputHolding = (value: string): HTMLInputElement | undefined =>
  [...root.querySelectorAll("input")].find((el) => el.value === value);

const focused = (): string | undefined => (document.activeElement as HTMLInputElement).value;

/** A row a `for` gave a key of its own, by where it stands, or by the `{key: …}` the program wrote. */
const loopRow = (i: number, child: TileNode): TileNode => ({
  kind: "row",
  key: `App_0|${i + 1}|`,
  row: { at: String(i), shown: "" },
  children: [child],
});
const keyedRow = (key: string, child: TileNode): TileNode => ({
  kind: "row",
  key,
  children: [child],
});

const secret = input({ bind: "secret", id: "sec", type: "password", value: "pass" });
const open = input({ bind: "open", id: "pub", value: "word" });

describe("a pass leaves the focus on the control that had it", () => {
  it.each([
    ["adds", "", "Hi"],
    ["removes", "Hi", ""],
  ])("when a fieldset %s its legend in front of an input with no bind or id", (_, from, to) => {
    const { was } = redraw(form(from), "b", form(to));
    expect(document.activeElement).toBe(was);
  });

  it.each<[string, TileNode, string, TileNode]>([
    [
      "a row before its own goes, whose index its bind takes",
      column(
        ...["a", "b", "c"].map((id, i) => keyedRow(id, input({ ...at(i), value: `${id}${id}` }))),
      ),
      "bb",
      column(...["b", "c"].map((id, i) => keyedRow(id, input({ ...at(i), value: `${id}${id}` })))),
    ],
    [
      "the index a control written once is bound through moves",
      column(input({ ...at(0), value: "first" })),
      "first",
      column(input({ ...at(1), value: "second" })),
    ],
    [
      "its id moves and its bind does not",
      column(input({ bind: "draft", id: "draft-1", value: "text" })),
      "text",
      column(input({ bind: "draft", id: "draft-2", value: "text" })),
    ],
  ])("when %s", (_, before, held, after) => {
    const { was } = redraw(before, held, after);
    expect(document.activeElement).toBe(was);
  });
});

describe("a control that a pass draws again has the focus and the caret again", () => {
  const rowOf = (id: string, i: number): TileNode =>
    loopRow(i, input({ ...at(id), value: `${id}${id}` }));

  it.each<[string, TileNode, string, TileNode]>([
    [
      "found by its bind where another container holds it",
      column(open),
      "word",
      { kind: "row", children: [open] },
    ],
    [
      "found by its id where another container holds it",
      column(input({ id: "q", value: "find" })),
      "find",
      { kind: "row", children: [input({ id: "q", value: "find" })] },
    ],
    [
      "found by its bind in a row of a list with no keys, whose rows moved up",
      column(...["a", "b", "c"].map(rowOf)),
      "bb",
      column(...["b", "c"].map(rowOf)),
    ],
    [
      "found by its place, having neither, where a sibling after it goes",
      column(input({ value: "find" }), { kind: "text", text: "clear" }),
      "find",
      column(input({ value: "find" })),
    ],
    [
      "found by its place where another control has its bind",
      column(input({ bind: "q", value: "one" }), input({ bind: "q", value: "two" }), secret),
      "two",
      column(input({ bind: "q", value: "one" }), input({ bind: "q", value: "two" })),
    ],
  ])("%s", (_, before, held, after) => {
    const { was } = redraw(before, held, after);
    const now = document.activeElement as HTMLInputElement;
    expect(now).not.toBe(was);
    expect([now.value, now.selectionStart, now.selectionEnd]).toEqual([held, 1, 1]);
    expect(was.isConnected).toBe(false);
  });

  it("where the first render takes over served markup", () => {
    const served = document.createElement("div");
    served.innerHTML = '<div><input value="a"><input value="b"></div>';
    root.replaceChildren(...served.childNodes);
    defined(inputHolding("b"), "the served input").focus();
    mount(
      appOf(() => column(input({ value: "a" }), input({ value: "b" }))),
      root,
      { served: true },
    );
    expect(focused()).toBe("b");
  });
});

describe("a control that is gone leaves the focus to no other", () => {
  const rowOf = (id: string): TileNode => keyedRow(id, input({ value: `${id}${id}` }));
  const boundRowOf = (id: string, i: number): TileNode =>
    keyedRow(id, input({ ...at(i), value: `${id}${id}` }));

  it.each<[string, TileNode, string, TileNode]>([
    ["to the one that takes its place", column(secret, open), "pass", column(open)],
    ["to the one drawn where it was", column(secret), "pass", column(open)],
    [
      "to the one with another id drawn where it was",
      column(input({ id: "a", value: "one" })),
      "one",
      column(input({ id: "b", value: "two" })),
    ],
    [
      "to the row after its own",
      column(...["a", "b", "c"].map(rowOf)),
      "bb",
      column(...["a", "c"].map(rowOf)),
    ],
    [
      "to the row after its own, whose bind takes its index",
      column(...["a", "b", "c"].map(boundRowOf)),
      "bb",
      column(...["a", "c"].map(boundRowOf)),
    ],
    [
      "to the element its own row leaves in a list with no keys",
      column(...["a", "b", "c"].map((id, i) => loopRow(i, input({ ...at(id), value: id + id })))),
      "bb",
      column(...["a", "c"].map((id, i) => loopRow(i, input({ ...at(id), value: id + id })))),
    ],
    [
      "to another that is bound to the same slot",
      column(
        input({ bind: "q", value: "one", place: "App.0.0" }),
        input({ bind: "q", value: "two", place: "App.0.1" }),
      ),
      "two",
      column(input({ bind: "q", value: "one", place: "App.0.0" })),
    ],
  ])("%s", (_, before, held, after) => {
    redraw(before, held, after);
    expect(document.activeElement).toBe(document.body);
  });
});
