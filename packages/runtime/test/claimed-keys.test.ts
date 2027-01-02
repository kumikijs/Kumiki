import type { AppShape, KeyChord, MountedApp, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { defined } from "./helpers/defined.ts";
import { freshRoot } from "./helpers/dom.ts";

const ENTER: KeyChord = { key: "Enter", held: [] };

/** A text area whose reducers each run on the keys written for it, noting the presses they get. */
function area(reducers: Record<string, readonly KeyChord[] | undefined>) {
  const ran: [name: string, payload: Record<string, unknown>][] = [];
  const names = Object.keys(reducers);
  const root = (): TileNode => ({
    kind: "textarea",
    props: {
      el: { id: "note" },
      onKeyDown: (el, press) =>
        names.reduce(
          (taken, name) => (app as MountedApp)._dispatch(name, el, press) || taken,
          false,
        ),
    },
  });
  const app: AppShape = bareApp({
    root,
    reducers: names.map((name): ReducerSpec => {
      const keys = reducers[name];
      return {
        name,
        event: { kind: "ui", ev: "key", ...(keys && { keys }) },
        apply: (_slots, { $event }) => {
          ran.push([name, $event as Record<string, unknown>]);
          return { slots: {}, emits: [] };
        },
      };
    }),
  });
  return { app, ran };
}

describe("a key pressed in a tile that listens", () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = freshRoot();
  });
  afterEach(() => {
    root.remove();
  });

  /** Presses a key in the area, and answers whether the browser does what it does with it. */
  const press = (init: KeyboardEventInit): boolean =>
    defined(root.querySelector("textarea"), "the area").dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );

  it("runs the reducer that takes it, and does nothing else", () => {
    const { app, ran } = area({ send: [ENTER] });
    mount(app, root);
    expect(press({ key: "Enter", code: "Enter" })).toBe(false);
    expect(ran).toEqual([
      [
        "send",
        {
          id: "note",
          key: "Enter",
          code: "Enter",
          shift: false,
          ctrl: false,
          alt: false,
          meta: false,
        },
      ],
    ]);
  });

  it("keeps what the browser does with one that no reducer takes", () => {
    const { app, ran } = area({ send: [ENTER] });
    mount(app, root);
    expect(press({ key: "Enter", shiftKey: true })).toBe(true);
    expect(press({ key: "a" })).toBe(true);
    expect(ran).toEqual([]);
  });

  it("keeps it where a reducer runs on any key", () => {
    const { app, ran } = area({ heard: undefined });
    mount(app, root);
    expect(press({ key: "Enter", shiftKey: true })).toBe(true);
    expect(ran).toMatchObject([["heard", { key: "Enter", shift: true }]]);
  });

  it("runs each reducer that hears it, whichever takes it", () => {
    const { app, ran } = area({
      heard: undefined,
      send: [ENTER],
      leave: [{ key: "Tab", held: [] }],
    });
    mount(app, root);
    expect(press({ key: "Enter" })).toBe(false);
    expect(ran.map(([name]) => name)).toEqual(["heard", "send"]);
  });

  it("leaves one that the input method takes", () => {
    const { app, ran } = area({ send: [ENTER] });
    mount(app, root);
    expect(press({ key: "Enter", keyCode: 229 })).toBe(true);
    expect(ran).toEqual([]);
  });

  it("has AltGr as neither of the keys that Windows has it as", () => {
    const { app, ran } = area({ typed: [{ key: "@", held: [] }] });
    mount(app, root);
    press({ key: "@", ctrlKey: true, altKey: true, modifierAltGraph: true });
    expect(ran).toMatchObject([["typed", { key: "@", ctrl: false, alt: false }]]);
  });

  it("runs the reducer of a key on another event of its tile", () => {
    const { app, ran } = area({ send: [ENTER] });
    mount(app, root);
    (app as MountedApp)._dispatch("send", { id: "note" });
    expect(ran).toEqual([["send", { id: "note" }]]);
  });
});
