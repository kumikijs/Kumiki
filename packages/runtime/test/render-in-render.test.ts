import type { AppShape, MountedApp } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("a render asked for while one is painting", () => {
  it("paints after it, with what the slots hold by then", () => {
    const shown: number[] = [];
    let writes = false;
    const app: AppShape = appOf(() => {
      const n = app.live?.n as number;
      shown.push(n);
      if (writes) {
        writes = false;
        (app as MountedApp)._setSlot("n", n + 1);
      }
      return { kind: "text", text: `n is ${n}` };
    });
    app.slots.n = { value: 0 } as AppShape["slots"][string];
    const { dispose } = mount(app, root);
    shown.length = 0;

    writes = true;
    app._rerender?.();

    expect(shown).toEqual([0, 1]);
    expect(root.textContent).toBe("n is 1");
    dispose();
  });
});

describe("a slot that is written each time the page is drawn", () => {
  /** How often the page is drawn for one render, where drawing it writes what `next` answers. */
  function paintsWriting(next: (n: number) => number) {
    let paints = 0;
    const app: AppShape = appOf(() => {
      paints++;
      const n = app.live?.n as number;
      (app as MountedApp)._setSlot("n", next(n));
      return { kind: "text", text: `n is ${n}` };
    });
    app.slots.n = { value: 0 } as AppShape["slots"][string];
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { dispose } = mount(app, root);
    const said = errors.mock.calls.map(([message]) => message);
    errors.mockRestore();
    const shown = root.textContent;
    dispose();
    return { paints, said, shown };
  }

  it("asks for no other render with the value it has", () => {
    expect(paintsWriting((n) => n)).toEqual({ paints: 1, said: [], shown: "n is 0" });
  });

  it("stops asking after 20 in a row, with the page drawn", () => {
    expect(paintsWriting((n) => n + 1)).toEqual({
      paints: 20,
      said: [
        "[kumiki] a slot is written each time the page is drawn, which asks for another render — stopped after 20 in a row",
      ],
      shown: "n is 19",
    });
  });
});

describe("an app that is mounted while another renders", () => {
  it("hears of the focus its own control takes", () => {
    const ran: string[] = [];
    const inner: AppShape = appOf(() => ({
      kind: "input",
      value: "",
      props: { onFocus: () => (inner as MountedApp)._dispatch("came", {}) },
    }));
    inner.reducers.push({
      name: "came",
      event: { kind: "ui", ev: "focus" },
      apply: () => {
        ran.push("came");
        return { slots: {}, emits: [] };
      },
    } as unknown as AppShape["reducers"][number]);
    const host = document.createElement("div");
    const outer: AppShape = appOf(() => ({ kind: "text", text: "outer" }));
    const { dispose } = mount(outer, root, {
      tiles: {
        text: () => {
          const { dispose: disposeInner } = mount(inner, host);
          host.querySelector("input")?.dispatchEvent(new FocusEvent("focus"));
          disposeInner();
          return host;
        },
      },
    });

    expect(ran).toEqual(["came"]);
    dispose();
  });
});

describe("a ui event that follows from the runtime's own change of the page", () => {
  /** An app whose input a `ui.blur` reducer watches, on a page that fires `blur` on its removal, as a browser does. */
  function watched() {
    let shown = true;
    const ran: string[] = [];
    const app: AppShape = appOf(() => ({
      kind: "column",
      children: shown
        ? [
            {
              kind: "input",
              value: "",
              props: { onBlur: () => (app as MountedApp)._dispatch("left", {}) },
            },
          ]
        : [],
    }));
    app.reducers.push({
      name: "left",
      event: { kind: "ui", ev: "blur" },
      apply: () => {
        ran.push("left");
        return { slots: {}, emits: [] };
      },
    } as unknown as AppShape["reducers"][number]);
    const { dispose } = mount(app, root);
    const input = defined(root.querySelector("input"), "the input");
    const column = defined(input.parentElement, "the column");
    const replaceChildren = column.replaceChildren.bind(column);
    column.replaceChildren = (...nodes) => {
      input.dispatchEvent(new FocusEvent("blur"));
      replaceChildren(...nodes);
    };
    return { app, input, ran, dispose, hide: () => (shown = false) };
  }

  it("runs no reducer, while the user's own does", () => {
    const { app, input, ran, dispose, hide } = watched();
    input.dispatchEvent(new FocusEvent("blur"));
    expect(ran).toEqual(["left"]);

    hide();
    app._rerender?.();

    expect(root.querySelector("input")).toBeNull();
    expect(ran).toEqual(["left"]);
    dispose();
  });
});
