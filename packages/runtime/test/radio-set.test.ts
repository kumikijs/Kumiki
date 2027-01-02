import type { AppShape, BindSegment, TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { control, fire, freshRoot } from "./helpers/dom.ts";

afterEach(() => {
  document.body.replaceChildren();
});

type Radio = Extract<TileNode, { kind: "radio" }>;

const radio = (bind: string, value: string, more: Partial<Radio> = {}): TileNode => ({
  kind: "radio",
  bind,
  value,
  selected: false,
  ...more,
});

const showing = (...children: TileNode[]): AppShape =>
  bareApp({
    slots: { plan: { value: "" }, seat: { value: "" } },
    root: () => ({ kind: "form", children }),
  });

const namesIn = (root: HTMLElement): string[] =>
  [...root.querySelectorAll("input")].map((input) => input.name);

/** The names of the radios of `children`, mounted. */
function namesOf(...children: TileNode[]): string[] {
  const root = freshRoot();
  mount(showing(...children), root);
  return namesIn(root);
}

describe("the radios of one bind without a group", () => {
  it("are one set, and those of another bind another", () => {
    const [free, pro, aisle, window] = namesOf(
      radio("plan", "free"),
      radio("plan", "pro"),
      radio("seat", "aisle"),
      radio("seat", "window"),
    );
    expect(free).not.toBe("");
    expect(pro).toBe(free);
    expect(aisle).not.toBe(free);
    expect(window).toBe(aisle);
  });

  it("are a set of their own in each row, whatever the text of its key", () => {
    const rows = ["a", 'a"]', "a%22]", "a\\"].map((key) => {
      const bindPath: BindSegment[] = [{ at: key }];
      return radio("plan", "x", { bindPath, selected: true });
    });
    const root = freshRoot();
    mount(showing(...rows), root);
    expect(new Set(namesIn(root)).size).toBe(rows.length);
    expect([...root.querySelectorAll("input")].map((input) => input.checked)).toEqual(
      rows.map(() => true),
    );
  });

  it("are a set of their own in each app on the page, and in each view of one", () => {
    const app = showing(radio("plan", "free"));
    const names = [app, app, showing(radio("plan", "free"))].flatMap((shape) => {
      const root = freshRoot();
      mount(shape, root);
      return namesIn(root);
    });
    expect(new Set(names).size).toBe(3);
  });

  it("go into another set with the place they are bound to", () => {
    let bind = "plan";
    const app = bareApp({
      slots: { plan: { value: "" }, seat: { value: "" } },
      root: () => ({
        kind: "column",
        children: [radio(bind, "x", { key: "k", props: { id: "one" } }), radio("seat", "y")],
      }),
    });
    const root = freshRoot();
    mount(app, root);
    const before = namesIn(root);
    expect(before[0]).not.toBe(before[1]);
    bind = "seat";
    app._rerender?.();
    const after = namesIn(root);
    expect(after[0]).toBe(after[1]);
  });
});

it("a radio with a group has that name, and one with neither a group nor a bind has none", () => {
  const unbound: TileNode = { kind: "radio", selected: false };
  expect(namesOf(radio("plan", "free", { group: "plans" }), unbound)).toEqual(["plans", ""]);
});

describe("what a form sends", () => {
  /** What a form around `root` holds, as it is sent or a script reads it. */
  const sent = (form: HTMLFormElement): string[] => {
    const formData = new FormData(form);
    // Not every DOM announces the entries of a `FormData` it makes.
    form.dispatchEvent(Object.assign(new Event("formdata", { bubbles: true }), { formData }));
    return [...formData.keys()];
  };

  it("holds no name the program did not write", () => {
    const root = freshRoot();
    const app = showing(
      radio("plan", "free", { selected: true }),
      radio("seat", "aisle", { selected: true, group: "seats" }),
    );
    mount(app, root);
    expect(sent(control<HTMLFormElement>(root, "form"))).toEqual(["seats"]);
  });

  it("holds none in a form of the page around the app either", () => {
    const form = document.createElement("form");
    form.innerHTML = '<input name="kumiki" value="1"><div></div>';
    document.body.append(form);
    const app = bareApp({
      slots: { plan: { value: "" } },
      root: () => radio("plan", "free", { selected: true }),
    });
    mount(app, control(form, "div"));
    expect(sent(form)).toEqual(["kumiki"]);
  });
});

it("choosing a radio of the set writes it, and the page shows the one chosen", () => {
  const app = bareApp({
    slots: { plan: { value: "free" } },
    root: () => ({
      kind: "column",
      children: ["free", "pro"].map((value) =>
        radio("plan", value, { selected: app.live?.plan === value }),
      ),
    }),
  });
  const root = freshRoot();
  mount(app, root);
  const [free, pro] = root.querySelectorAll("input");
  if (!free || !pro) throw new Error("no radios");
  pro.checked = true;
  fire(pro, "change");
  expect(app.live?.plan).toBe("pro");
  expect([free.checked, pro.checked]).toEqual([false, true]);
});
