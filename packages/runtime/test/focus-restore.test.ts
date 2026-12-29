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
  fields: Omit<Input, "kind"> & Pick<TileNode, "key" | "place" | "row" | "written">,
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
  if (was.selectionStart !== null) was.setSelectionRange(1, 1);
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

const choice = (value: string): TileNode => ({ kind: "radio", bind: "size", value });
/** What a choice's `<input>` has for a value. */
const chosen = (value: string): string => JSON.stringify(value);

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
    [
      "its id shows what is typed in it",
      column(input({ id: "tag-red", value: "red", written: 1 })),
      "red",
      column(input({ id: "tag-redd", value: "redd", written: 1 })),
    ],
    [
      "its row moves up, and with it an id that counts the rows",
      column(
        ...["a", "b", "c"].map((id, i) =>
          keyedRow(id, input({ id: `at-${i}`, value: id + id, written: 1 })),
        ),
      ),
      "bb",
      column(
        ...["b", "c"].map((id, i) =>
          keyedRow(id, input({ id: `at-${i}`, value: id + id, written: 1 })),
        ),
      ),
    ],
    [
      "its row moves up in a list that one with no keys holds",
      loopRow(
        0,
        column(
          ...["a", "b", "c"].map((id, i) => keyedRow(id, input({ ...at(i), value: `${id}${id}` }))),
        ),
      ),
      "cc",
      loopRow(
        0,
        column(
          ...["a", "c"].map((id, i) => keyedRow(id, input({ ...at(i), value: `${id}${id}` }))),
        ),
      ),
    ],
  ])("when %s", (_, before, held, after) => {
    const { was } = redraw(before, held, after);
    expect(document.activeElement).toBe(was);
  });
});

describe("a control that a pass draws again has the focus and the caret again", () => {
  const find = input({ value: "find", written: 1 });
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
      "found by how it is written, having neither, where a sibling ahead of it goes",
      column({ kind: "text", text: "clear" }, input({ value: "note" }), find),
      "find",
      column(input({ value: "note" }), find),
    ],
    [
      "found by its place, having neither, in a row whose key shows what is typed",
      column(loopRow(0, find), { ...loopRow(1, input({ value: "" })), key: "App_0||" }),
      "find",
      column(
        { kind: "card", key: "App_0|now|", row: { at: "0", shown: "now" }, children: [find] },
        { ...loopRow(1, input({ value: "" })), key: "App_0||" },
      ),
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

  it.each<[string, string, TileNode, (el: HTMLInputElement) => string]>([
    ["a choice of a group", chosen("m"), column(choice("s"), choice("m")), ({ value }) => value],
    [
      "a box with an id",
      "on",
      column({ kind: "check", checked: false, props: { id: "wide" } }),
      (el) => (el.parentElement?.id === "wide" ? "on" : ""),
    ],
  ])("where another container holds %s", (_, held, before, holds) => {
    const { was } = redraw(before, held, { ...before, kind: "row" } as TileNode);
    expect(document.activeElement).not.toBe(was);
    expect(holds(document.activeElement as HTMLInputElement)).toBe(held);
  });

  it("where the first render takes over a served group of choices", () => {
    const served = '<label><input type="radio" data-kumiki-bind="size"></label>';
    root.innerHTML = `<div>${served}${served}</div>`;
    root.querySelectorAll("input")[1]?.focus();
    mount(
      appOf(() => column(choice("s"), choice("m"))),
      root,
      { served: true },
    );
    expect(focused()).toBe(chosen("m"));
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
  /** A row a `for` keyed by what it shows, which another may show too. */
  const sameRow = (shown: string, i: number): TileNode => ({
    kind: "row",
    key: `App_0|${shown}|${i === 0 ? 0 : 1}`,
    alike: shown,
    row: { at: String(i), shown },
    children: [input({ value: shown })],
  });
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
      "to the one written after it that is drawn where it was, neither having a bind or an id",
      column(input({ value: "one", written: 1 })),
      "one",
      column(input({ value: "two", written: 2 })),
    ],
    [
      "to the one that another entry of its slot is written for",
      column(input({ ...at("secret"), value: "pass", written: 1 })),
      "pass",
      column(input({ ...at("note"), value: "word", written: 2 })),
    ],
    [
      "to the next choice of its group",
      column(choice("s"), choice("m")),
      chosen("s"),
      column(choice("m")),
    ],
    [
      "to the next choice of its group, drawn where it was",
      column(choice("s")),
      chosen("s"),
      column(choice("m")),
    ],
    [
      "to a button of its id, which the key that ends the edit would press",
      column(input({ id: "title", value: "draft" })),
      "draft",
      column({ kind: "button", text: "draft", props: { id: "title" } }),
    ],
    [
      "to a row of its list that shows the same",
      column(...["x", "y", "x"].map((shown, i) => sameRow(shown, i))),
      "x",
      column(...["y", "x"].map((shown, i) => sameRow(shown, i))),
    ],
    [
      "to the row that is called by what it was, where another container holds them",
      column(
        ...["a", "b"].map((id, i) =>
          keyedRow(id, input({ id: `at-${i}`, value: id + id, written: 1 })),
        ),
      ),
      "aa",
      { kind: "card", children: [keyedRow("b", input({ id: "at-0", value: "bb", written: 1 }))] },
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
