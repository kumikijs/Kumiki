import {
  type AppShape,
  installConfirm,
  installToast,
  mount,
  type TileNode,
} from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appOf } from "./helpers/app.ts";
import { answer, dialogs } from "./helpers/confirm.ts";
import { control, freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;
let dispose: () => void;

beforeEach(() => {
  root = freshRoot();
});

afterEach(() => {
  dispose();
  root.remove();
  document.body.replaceChildren();
});

/** Lets what a render put in the page, or took out of it, be followed. */
const settled = (): Promise<void> => new Promise((done) => setTimeout(done));

const button = (id: string, props: Record<string, unknown> = {}): TileNode => ({
  kind: "button",
  text: id,
  props: { id, ...props },
});

type Modal = { open?: boolean; onClose?: () => void; key?: string };

const modal = (id: string, children: TileNode[], { onClose, key, ...rest }: Modal): TileNode =>
  ({
    kind: "modal",
    children,
    props: { id, onClose },
    ...rest,
    ...(key ? { key } : {}),
  }) as TileNode;

/** Mounts the tiles `drawn` answers, and hands back what draws them again. */
async function show(drawn: () => TileNode[]): Promise<() => Promise<void>> {
  const app: AppShape & { _rerender?: () => void } = appOf(() => ({
    kind: "column",
    children: drawn(),
  }));
  dispose = mount(app, root, { builtins: [installConfirm, installToast] }).dispose;
  effects = app.effects;
  await settled();
  return async () => {
    app._rerender?.();
    await settled();
  };
}

let effects: AppShape["effects"];
const emit = (name: string, input: unknown): void => {
  void effects[name]?.invoke(input, { has: () => false, provider: () => undefined });
};

const dialog = (id: string): HTMLDialogElement => control<HTMLDialogElement>(root, `#${id}`);
const focused = (): string | undefined => document.activeElement?.id;
const focus = (id: string): void => control(document, `#${id}`).focus();

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

describe("a modal", () => {
  it("is a dialog that is modal while it is open", async () => {
    let open = false;
    const redraw = await show(() => [modal("m", [button("in")], { open })]);
    expect(dialog("m").tagName).toBe("DIALOG");
    expect(dialog("m").open).toBe(false);
    open = true;
    await redraw();
    expect(dialog("m").open).toBe(true);
    open = false;
    await redraw();
    expect(dialog("m").open).toBe(false);
  });

  it.each([
    ["its first control", [button("off", { disabled: true }), button("in")], "in"],
    ["itself, where nothing in it takes the focus", [button("off", { disabled: true })], "m"],
  ])("gives the focus to %s", async (_, children, id) => {
    await show(() => [modal("m", children, { open: true })]);
    expect(focused()).toBe(id);
  });

  it.each([
    ["it is closed", (open: boolean) => [modal("m", [button("in")], { open })]],
    ["it is gone", (open: boolean) => (open ? [modal("m", [button("in")], {})] : [])],
  ])("gives the focus back when %s", async (_, drawn) => {
    let open = false;
    const redraw = await show(() => [
      button("opener"),
      { kind: "box", children: drawn(open) } as TileNode,
    ]);
    for (let i = 0; i < 2; i++) {
      focus("opener");
      open = true;
      await redraw();
      expect(focused()).toBe("in");
      open = false;
      await redraw();
      expect(focused()).toBe("opener");
    }
  });

  it("gives the focus to the control drawn again with the id of the one that had it", async () => {
    let open = false;
    const redraw = await show(() => [
      { kind: open ? "row" : "column", children: [button("opener")] } as TileNode,
      modal("m", [button("in")], { open }),
    ]);
    focus("opener");
    open = true;
    await redraw();
    open = false;
    await redraw();
    expect(focused()).toBe("opener");
  });

  it("leaves the focus with the control that took it as the modal closed", async () => {
    let step: "before" | "open" | "after" = "before";
    const redraw = await show(() => [
      button("opener"),
      modal("m", [button("in")], { open: step === "open" }),
      { kind: "input", id: "next", props: { auto_focus: step === "after" } },
    ]);
    focus("opener");
    step = "open";
    await redraw();
    step = "after";
    await redraw();
    expect(focused()).toBe("next");
  });

  it("gives the focus back to what opened the first of two, drawn one for the other", async () => {
    let shown: string | undefined;
    const redraw = await show(() => [
      button("opener"),
      ...(shown ? [modal(shown, [button("in")], { key: shown })] : []),
    ]);
    focus("opener");
    for (const id of ["one", "two", undefined]) {
      shown = id;
      await redraw();
      expect(focused()).toBe(id ? "in" : "opener");
    }
  });

  it("is up only while what it stands in is shown", async () => {
    let open = false;
    const redraw = await show(() => [
      modal("outer", [button("a"), modal("inner", [button("b")], { open: true })], { open }),
    ]);
    expect(dialog("inner").open).toBe(false);
    open = true;
    await redraw();
    expect([dialog("outer").open, dialog("inner").open]).toEqual([true, true]);
    expect(focused()).toBe("b");
    open = false;
    await redraw();
    expect([dialog("outer").open, dialog("inner").open]).toEqual([false, false]);
  });
});

describe("Escape in a modal", () => {
  it("asks the uppermost one to close, which stays until the program closes it", async () => {
    const asked: string[] = [];
    await show(() => [
      modal("one", [button("a")], { onClose: () => asked.push("one") }),
      modal("two", [button("b")], { onClose: () => asked.push("two") }),
    ]);
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(asked).toEqual(["two"]);
    expect(dialog("two").open).toBe(true);
  });

  it("asks nothing of the one below when the program closes the uppermost on the key", async () => {
    const asked = vi.fn();
    let open = true;
    const redraw = await show(() => [
      modal("one", [button("a")], { onClose: asked }),
      modal("two", [button("b")], { open, onClose: asked }),
    ]);
    control(root, "#b").addEventListener("keydown", () => {
      open = false;
      void redraw();
    });
    press("Escape");
    await settled();
    expect(dialog("two").open).toBe(false);
    expect(asked).not.toHaveBeenCalled();
  });

  it.each([
    ["it is held down", { repeat: true }],
    ["it ends the composition of a word", { isComposing: true }],
  ])("asks nothing while %s", async (_, init) => {
    const asked = vi.fn();
    await show(() => [modal("m", [button("a")], { onClose: asked })]);
    press("Escape", init);
    expect(asked).not.toHaveBeenCalled();
  });

  it("is for the confirm or the toast it is pressed in, and not for the modal", async () => {
    const asked = vi.fn();
    await show(() => [modal("m", [button("a")], { onClose: asked })]);
    emit("confirm", { title: "Sure?" });
    await settled();
    press("Escape");
    await settled();
    expect(document.querySelector("[data-kumiki-confirm]")).toBeNull();
    expect(focused()).toBe("a");
    emit("toast", { kind: "error", text: "Not saved" });
    control(document, "[data-kumiki-toast-dismiss]").focus();
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(document.querySelector("[data-kumiki-toast]")).toBeNull();
    expect(asked).not.toHaveBeenCalled();
    press("Escape");
    expect(asked).toHaveBeenCalledOnce();
  });

  it("runs onClose when the browser asks to close it, and stays open", async () => {
    const asked = vi.fn();
    await show(() => [modal("m", [button("a")], { onClose: asked })]);
    const cancel = new Event("cancel", { cancelable: true });
    dialog("m").dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(asked).toHaveBeenCalledOnce();
    // One from a file input in it, which bubbles.
    control(root, "#a").dispatchEvent(new Event("cancel", { bubbles: true }));
    expect(asked).toHaveBeenCalledOnce();
  });
});

describe("a toast beside a modal", () => {
  const home = (): Element | null | undefined =>
    document.querySelector("[data-kumiki-toast-stack]")?.parentElement;

  it("is shown in the uppermost modal while one is open, and in the page after", async () => {
    let shown = ["one"];
    const redraw = await show(() =>
      ["one", "two"].map((id) => modal(id, [button(`in-${id}`)], { open: shown.includes(id) })),
    );
    emit("toast", { kind: "error", text: "Not saved" });
    await settled();
    expect(home()).toBe(dialog("one"));
    for (const [ids, at] of [
      [["one", "two"], () => dialog("two")],
      [["one"], () => dialog("one")],
      [[], () => document.body],
    ] as const) {
      shown = [...ids];
      await redraw();
      expect(home()).toBe(at());
    }
  });

  it("stays in the modal as a render changes what else is in it", async () => {
    let inside = ["a"];
    const redraw = await show(() => [
      modal(
        "m",
        inside.map((id) => button(id)),
        {},
      ),
    ]);
    emit("toast", { kind: "error", text: "Not saved" });
    await settled();
    for (inside of [["a", "b"], []]) {
      await redraw();
      expect([...dialog("m").querySelectorAll("button[id]")].map((el) => el.id)).toEqual(inside);
      expect(home()).toBe(dialog("m"));
    }
  });

  it("is in one stack with the next, in a modal of a shadow root as well", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    host.attachShadow({ mode: "open" }).append(root);
    await show(() => [modal("m", [button("a")], {})]);
    for (const text of ["Not saved", "Not sent"]) {
      emit("toast", { kind: "error", text });
      await settled();
    }
    const stacks = dialog("m").querySelectorAll("[data-kumiki-toast-stack]");
    expect([...stacks].map((el) => el.querySelectorAll("[data-kumiki-toast]").length)).toEqual([2]);
  });

  it("stays when the modal it is shown in goes with the app", async () => {
    await show(() => [modal("m", [button("a")], {})]);
    const other = freshRoot();
    const { dispose: stop } = mount(
      appOf(() => modal("n", [button("b")], {})),
      other,
    );
    await settled();
    emit("toast", { kind: "error", text: "Not saved" });
    await settled();
    expect(other.contains(home() ?? null)).toBe(true);
    stop();
    await settled();
    expect(home()).toBe(dialog("m"));
  });
});

describe("a confirm", () => {
  it.each(["yes", "no"] as const)("gives the focus back once it is answered %s", async (say) => {
    await show(() => [button("asks")]);
    focus("asks");
    emit("confirm", { title: "Sure?" });
    await settled();
    expect(document.querySelector<HTMLDialogElement>("[data-kumiki-confirm]")?.open).toBe(true);
    answer(dialogs()[0], say);
    await settled();
    expect(focused()).toBe("asks");
  });
});
