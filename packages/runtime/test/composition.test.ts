import type { MountedApp, TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { control, fire, freshRoot } from "./helpers/dom.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

type Field = "input" | "textarea" | "editable";
const FIELDS: Field[] = ["input", "textarea", "editable"];

/** How the field is tied to `slot name`: by `bind`, or by `value` and the reducer alone. */
type Tie = "bind" | "value";

type Shown = {
  app: MountedApp;
  text: () => string;
  write: (text: string) => void;
  end: () => void;
};

/** A field of `slot name`, which a reducer on `ui.input` writes again as `rewrite` has it. */
function mountField(
  kind: Field,
  tie: Tie,
  rewrite: (text: string) => string,
  refine?: (text: unknown) => boolean,
): Shown {
  const app = bareApp({
    slots: { name: { value: "", ...(refine ? { refine } : {}) } },
    reducers: [
      {
        name: "norm",
        event: { kind: "ui", ev: "input" },
        apply: (_, { $event }) => ({
          slots: { name: rewrite(($event as { value: string }).value) },
          written: [{ slot: "name", path: [] }],
          emits: [],
        }),
      },
    ],
    root: () => {
      const held = String(app.live?.name ?? "");
      const props = {
        onInput: (payload: Record<string, unknown>) => app._dispatch?.("norm", payload),
      };
      const tied = tie === "bind" ? { bind: "name" } : kind === "editable" ? { oneWay: true } : {};
      return {
        kind,
        ...tied,
        ...(kind === "editable" ? { text: held } : { value: held }),
        props,
      } as TileNode;
    },
  }) as MountedApp;
  const root = freshRoot();
  mount(app, root);
  const el = control<HTMLInputElement>(root, `[data-kumiki-tile="${kind}"]`);
  return {
    app,
    text: () => (kind === "editable" ? (el.textContent ?? "") : el.value),
    write: (text) => {
      if (kind === "editable") el.textContent = text;
      else el.value = text;
      fire(el, "input");
    },
    end: () => {
      fire(el, "compositionend");
      vi.runAllTimers();
    },
  };
}

const compose = (root: ParentNode = document): void =>
  fire(control(root, "[data-kumiki-tile]"), "compositionstart");

const katakana = (text: string): string => text.replace("に", "ニ");

describe.each(FIELDS)("a word composed in an %s", (kind) => {
  it.each<Tie>([
    "bind",
    "value",
  ])("is what a reducer made of it once it is composed, and not before (%s)", (tie) => {
    const field = mountField(kind, tie, katakana);
    compose();
    field.write("に");
    expect(field.app.live.name).toBe("ニ");
    expect(field.text()).toBe("に");
    field.write("にん");
    expect(field.text()).toBe("にん");
    field.end();
    expect(field.app.live.name).toBe("ニん");
    expect(field.text()).toBe("ニん");
  });

  it("is taken from the field when a reducer writes what the slot already held", () => {
    const field = mountField(kind, "bind", () => "");
    compose();
    field.write("に");
    field.end();
    expect(field.text()).toBe("");
  });

  it("stays when the slot refuses it", () => {
    const field = mountField(
      kind,
      "bind",
      (text) => text,
      (text) => text !== "に",
    );
    compose();
    field.write("に");
    field.end();
    expect(field.app.live.name).toBe("");
    expect(field.text()).toBe("に");
  });

  it("is what a reducer made of it when the slot refuses the word itself", () => {
    const field = mountField(kind, "bind", katakana, (text) => text !== "に");
    compose();
    field.write("に");
    field.end();
    expect(field.app.live.name).toBe("ニ");
    expect(field.text()).toBe("ニ");
  });

  it("is left alone when another is being composed by then", () => {
    const field = mountField(kind, "bind", katakana);
    compose();
    field.write("に");
    fire(control(document, "[data-kumiki-tile]"), "compositionend");
    compose();
    vi.runAllTimers();
    expect(field.text()).toBe("に");
  });
});
