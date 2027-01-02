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

type Surface = { open?: boolean; onClose?: () => void; key?: string; title?: string };
type Kind = "modal" | "drawer" | "popover";

const modal = (id: string, children: TileNode[], props: Surface): TileNode =>
  surface("modal", id, children, props);

const surface = (
  kind: Kind,
  id: string,
  children: TileNode[],
  { onClose, key, ...rest }: Surface,
): TileNode =>
  ({
    kind,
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
  const caps = { has: () => false, provider: () => undefined };
  void effects[name]?.invoke(input, caps, new AbortController().signal, () => {});
};

const dialog = (id: string): HTMLDialogElement => control<HTMLDialogElement>(root, `#${id}`);
const focused = (): string | undefined => document.activeElement?.id;
const focus = (id: string): void => control(document, `#${id}`).focus();

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

describe.each(["modal", "drawer"] as const)("a %s", (kind) => {
  const dialogOf = (id: string, children: TileNode[], props: Surface): TileNode =>
    surface(kind, id, children, props);

  it("is a dialog that is modal while it is open", async () => {
    let open = false;
    const redraw = await show(() => [dialogOf("m", [button("in")], { open })]);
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
    await show(() => [dialogOf("m", children, { open: true })]);
    expect(focused()).toBe(id);
  });

  it.each([
    ["it is closed", (open: boolean) => [dialogOf("m", [button("in")], { open })]],
    ["it is gone", (open: boolean) => (open ? [dialogOf("m", [button("in")], {})] : [])],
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
      dialogOf("m", [button("in")], { open }),
    ]);
    focus("opener");
    open = true;
    await redraw();
    open = false;
    await redraw();
    expect(focused()).toBe("opener");
  });

  it("gives the focus to nothing when nothing had it, though something had the time before", async () => {
    let open = false;
    const redraw = await show(() => [button("opener"), dialogOf("m", [button("in")], { open })]);
    focus("opener");
    for (const back of ["opener", ""]) {
      open = true;
      await redraw();
      open = false;
      await redraw();
      expect(focused()).toBe(back);
      control(root, "#opener").blur();
      await settled();
    }
  });

  it("leaves the focus with the control that took it as the modal closed", async () => {
    let step: "before" | "open" | "after" = "before";
    const redraw = await show(() => [
      button("opener"),
      dialogOf("m", [button("in")], { open: step === "open" }),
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
      ...(shown ? [dialogOf(shown, [button("in")], { key: shown })] : []),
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
      dialogOf("outer", [button("a"), dialogOf("inner", [button("b")], { open: true })], { open }),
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

describe.each(["modal", "drawer"] as const)("the page behind a %s", (kind) => {
  afterEach(() => {
    document.documentElement.removeAttribute("style");
    document.body.removeAttribute("style");
  });

  it.each([
    ["the window scrolls by its own", "", "body"],
    ["the page says how the window scrolls", "auto", "html"],
  ])("does not scroll until the last one closes, where %s", async (_, overflow, held) => {
    document.documentElement.style.overflow = overflow;
    const scroller = control(document, held);
    let shown: string[] = [];
    const redraw = await show(() =>
      ["one", "two"].map((id) => surface(kind, id, [button(id)], { open: shown.includes(id) })),
    );
    for (const [ids, now] of [
      [["one"], "hidden"],
      [["one", "two"], "hidden"],
      [["two"], "hidden"],
      [[], overflow],
    ] as const) {
      shown = [...ids];
      await redraw();
      expect(scroller.style.overflow).toBe(now);
    }
  });

  it("scrolls again when that goes with the app, and scrolls beside a popover", async () => {
    await show(() => [surface(kind, "m", [button("a")], {})]);
    expect(document.body.style.overflow).toBe("hidden");
    dispose();
    await settled();
    expect(document.body.style.overflow).toBe("");
    await show(() => [surface("popover", "p", [button("b")], {})]);
    expect(document.body.style.overflow).toBe("");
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

  it("leaves what stood beside the page's body there again", async () => {
    const panel = document.createElement("div");
    panel.dataset.kumikiAbove = "";
    document.documentElement.append(panel);
    let shown = ["one", "two"];
    const redraw = await show(() =>
      ["one", "two"].map((id) => modal(id, [button(`in-${id}`)], { open: shown.includes(id) })),
    );
    expect(panel.parentElement).toBe(dialog("two"));
    shown = ["one"];
    await redraw();
    expect(panel.parentElement).toBe(dialog("one"));
    shown = [];
    await redraw();
    expect(panel.parentElement).toBe(document.documentElement);
    panel.remove();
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

describe("a popover", () => {
  const page = (open: boolean, onClose: (() => void) | undefined, opener = {}): TileNode[] => [
    button("opener", opener),
    { kind: "text", text: "beside", props: { id: "beside" } },
    surface(
      "popover",
      "s",
      [{ kind: "text", text: "in it", props: { id: "text" } }, button("in")],
      {
        open,
        title: "Title",
        ...(onClose ? { onClose } : {}),
      },
    ),
  ];

  it.each<[what: string, times: number, act: () => void]>([
    ["a click outside", 1, () => control(root, "#beside").click()],
    ["a click on the page around the app", 1, () => document.body.click()],
    ["Escape", 1, () => press("Escape")],
    ["another key", 0, () => press("Enter")],
    ["a click on what it holds", 0, () => control(root, "#text").click()],
    ["a click on its title", 0, () => control(root, "#s h2").click()],
    ["a click on an empty place in it", 0, () => control(root, "#s").click()],
    ["the user selecting a text from in it to outside", 0, () => drag("#text", "#beside")],
    ["the user selecting a text from outside into it", 0, () => drag("#beside", "#text")],
    ["a click on a toast", 0, () => clickToast()],
  ])("runs its onClose at %s: %i", async (_, times, act) => {
    const asked = vi.fn();
    await show(() => page(true, asked));
    act();
    expect(asked).toHaveBeenCalledTimes(times);
  });

  it("is open after the click that opens it, and closed after the next one there", async () => {
    let open = false;
    const set = (to: boolean) => () => {
      open = to;
      void redraw();
    };
    for (const press of [() => set(!open)(), set(true)]) {
      const redraw_ = await show(() => page(open, set(false), { onClick: press }));
      redraw = redraw_;
      for (const after of [true, false, true, false]) {
        control(root, "#opener").click();
        await settled();
        expect(open).toBe(after);
      }
      dispose();
    }
  });
  let redraw: () => Promise<void>;

  it("leaves the focus where it is as it opens, and gives it back if it closes with it", async () => {
    let open = false;
    const again = await show(() => page(open, () => {}));
    for (const inside of [true, false]) {
      focus("opener");
      open = true;
      await again();
      expect(focused()).toBe("opener");
      if (inside) focus("in");
      open = false;
      await again();
      expect(focused()).toBe("opener");
    }
    open = true;
    await again();
    (document.activeElement as HTMLElement).blur();
    open = false;
    await again();
    expect(document.activeElement).toBe(document.body);
  });
});

/** A press on one element that ends on another, which a browser tells their common parent of. */
function drag(from: string, to: string): void {
  control(root, from).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  control(root, to).dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  let around: Element = control(root, from);
  while (!around.contains(control(root, to))) around = around.parentElement as Element;
  around.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
}

function clickToast(): void {
  emit("toast", { kind: "error", text: "Not saved" });
  control(document, "[data-kumiki-toast-dismiss]").click();
}

describe("surfaces open together", () => {
  const drawn = (
    asked: string[],
    ...open: [kind: Kind, id: string, children?: TileNode[]][]
  ): TileNode[] =>
    open.map(([kind, id, children = []]) =>
      surface(kind, id, [button(`in-${id}`), ...children], { onClose: () => asked.push(id) }),
    );

  it("ask only the one that opened last on Escape", async () => {
    const asked: string[] = [];
    await show(() => drawn(asked, ["popover", "a"], ["popover", "b"]));
    press("Escape");
    expect(asked).toEqual(["b"]);
  });

  it("ask the next one on Escape where the uppermost has no onClose", async () => {
    const asked: string[] = [];
    await show(() => [...drawn(asked, ["drawer", "a"]), surface("popover", "b", [], {})]);
    press("Escape");
    expect(asked).toEqual(["a"]);
  });

  it("ask each that the click is outside of", async () => {
    const asked: string[] = [];
    await show(() => drawn(asked, ["popover", "a", drawn(asked, ["popover", "b"])]));
    control(root, "#in-b").click();
    expect(asked).toEqual([]);
    control(root, "#in-a").click();
    expect(asked).toEqual(["b"]);
    document.body.click();
    expect(asked).toEqual(["b", "b", "a"]);
  });

  it("ask nothing of what a modal is over", async () => {
    const asked: string[] = [];
    await show(() =>
      drawn(asked, ["popover", "a"], ["modal", "m", drawn(asked, ["popover", "p"])]),
    );
    control(root, "#in-m").click();
    expect(asked).toEqual(["p"]);
    // The backdrop, which asks for the popover on it alone.
    control(root, "#m").click();
    expect(asked).toEqual(["p", "p"]);
  });

  it("ask a modal on a click on its backdrop, unless the press began in it", async () => {
    const asked: string[] = [];
    await show(() => drawn(asked, ["popover", "a"], ["modal", "m"]));
    control(root, "#m").click();
    expect(asked).toEqual(["m"]);
    drag("#in-m", "#m");
    expect(asked).toEqual(["m"]);
  });

  it.each([
    ["modal", "on the space around what it holds", { clientX: 110, clientY: 110 }, []],
    ["modal", "beside it", { clientX: 90, clientY: 110 }, ["d"]],
    ["drawer", "on the space around what it holds", { clientX: 299, clientY: 199 }, []],
    ["drawer", "under it", { clientX: 110, clientY: 210 }, ["d"]],
  ] as const)("ask a %s on a press %s, as its backdrop alone is outside: %j", async (kind, _, at, due) => {
    const asked: string[] = [];
    await show(() => drawn(asked, [kind, "d"]));
    const el = dialog("d");
    el.getBoundingClientRect = () => new DOMRect(100, 100, 200, 100);
    for (const type of ["pointerdown", "pointerup"]) {
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, ...at }));
    }
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, ...at }));
    expect(asked).toEqual(due);
  });
});
