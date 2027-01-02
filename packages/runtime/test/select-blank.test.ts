import type { MountedApp, TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { smoke } from "../src/smoke.ts";
import { bareApp } from "./helpers/app.ts";
import { control, fire, freshRoot } from "./helpers/dom.ts";
import { serverElement } from "./helpers/ssr-elements.ts";

afterEach(() => {
  document.body.replaceChildren();
});

type Select = Extract<TileNode, { kind: "select" }>;

const optionsOf = (...values: string[]) => values.map((value) => ({ label: value, value }));

/** A `select` bound to `slot plan`, which starts as `""`, and what it shows. */
function mountSelect(more: Partial<Select> = {}) {
  const app = bareApp({
    slots: { plan: { value: "" }, offered: { value: optionsOf("free", "pro") } },
    root: () =>
      ({
        kind: "select",
        bind: "plan",
        value: app.live?.plan,
        options: app.live?.offered as Select["options"],
        ...more,
      }) as Select,
  }) as MountedApp;
  const root = freshRoot();
  mount(app, root);
  const select = control<HTMLSelectElement>(root, "select");
  const pick = (index: number): void => {
    select.selectedIndex = index;
    fire(select, "change");
  };
  return { app, select, pick };
}

describe("a select whose value is none of its options", () => {
  // That it is blank as it is first drawn, too, is for a browser to show: happy-dom chooses an
  // option as the element goes into the page.
  it("turns blank as the options change under the value, and back as they return", () => {
    const { app, select, pick } = mountSelect();
    pick(1);
    app._setSlot("offered", optionsOf("free", "team"));
    expect([select.selectedIndex, app.live.plan]).toEqual([-1, "pro"]);
    app._setSlot("offered", optionsOf("free", "pro"));
    expect(select.selectedIndex).toBe(1);
  });

  it("shows its placeholder when it has one", () => {
    const { select } = mountSelect({ placeholder: "Choose" });
    expect(select.selectedOptions[0]?.textContent).toBe("Choose");
  });

  it("is blank again after an event that no reducer took up", () => {
    const onChange = vi.fn();
    const app = bareApp({
      slots: {},
      root: () => ({
        kind: "select",
        value: "",
        options: optionsOf("a", "b"),
        props: { onChange },
      }),
    });
    const root = freshRoot();
    mount(app, root);
    const select = control<HTMLSelectElement>(root, "select");
    select.selectedIndex = 0;
    fire(select, "change");
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ value: "a" }));
    expect(select.selectedIndex).toBe(-1);
  });

  it("is served with a blank choice that the list does not show", () => {
    const served = serverElement({ kind: "select", value: "", options: optionsOf("free", "pro") });
    const [blank, ...options] = served.querySelectorAll("option");
    expect(blank?.outerHTML).toBe('<option value="" disabled="" selected="" hidden=""></option>');
    expect(options.map((option) => option.textContent)).toEqual(["free", "pro"]);
  });

  it("has its only option chosen by smoke", async () => {
    const app = bareApp({
      slots: { plan: { value: "" } },
      root: () => ({
        kind: "select",
        bind: "plan",
        value: app.live?.plan,
        options: optionsOf("free"),
      }),
    });
    await smoke(app, freshRoot());
    expect(app.live?.plan).toBe("free");
  });
});

it.each([
  [
    "drawn",
    (node: TileNode) => {
      const root = freshRoot();
      mount(bareApp({ slots: {}, root: () => node }), root);
      return root;
    },
  ],
  ["served", serverElement],
] as const)("a select the program gives no value shows its first option (%s)", (_, draw) => {
  const select = control<HTMLSelectElement>(
    draw({ kind: "select", options: optionsOf("a", "b") }).parentElement ?? document,
    "select",
  );
  expect(select.options.length).toBe(2);
  expect(select.selectedIndex).toBe(0);
});
