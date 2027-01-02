import { type AppShape, installConfirm, mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appOf } from "./helpers/app.ts";
import { answer, dialogs } from "./helpers/confirm.ts";
import { freshRoot } from "./helpers/dom.ts";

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

const settled = (): Promise<void> => new Promise((done) => setTimeout(done));

type Ran = { reducer: string; payload: Record<string, unknown> };

/** Mounts an app that asks `input`, and hands back what its reducers have run on. */
async function ask(input: Record<string, unknown>, target: HTMLElement = root): Promise<Ran[]> {
  const ran: Ran[] = [];
  const reducers = ["gone", "kept"].map((name) => ({
    name,
    event: { kind: "lifecycle", name: "confirm.answer" } as const,
    apply: (_: unknown, payload: Record<string, unknown>) => {
      ran.push({ reducer: name, payload });
      return { slots: {}, emits: [] };
    },
  }));
  const shape: AppShape = {
    ...appOf(() => ({ kind: "button", text: "asks", props: { id: "asks" } })),
    reducers,
  };
  dispose = mount(shape, target, { builtins: [installConfirm] }).dispose;
  const caps = { has: () => false, provider: () => undefined };
  const asked = { title: "Delete?", onYes: "gone", onNo: "kept", ...input };
  void shape.effects.confirm?.invoke(asked, caps, new AbortController().signal, () => {});
  await settled();
  return ran;
}

const dialog = (): HTMLElement => {
  const [only] = dialogs();
  if (!only) throw new Error("no confirm is open");
  return only;
};

const textOf = (ids: string | null): string | undefined =>
  (ids && document.getElementById(ids)?.textContent) || undefined;

const buttons = (): (string | null)[] =>
  [...dialog().querySelectorAll("button")].map((el) => el.textContent);

describe("the dialog of a confirm", () => {
  it("is an alertdialog that its title names and its message describes", async () => {
    await ask({ message: "This cannot be undone." });
    expect(dialog().getAttribute("role")).toBe("alertdialog");
    expect(textOf(dialog().getAttribute("aria-labelledby"))).toBe("Delete?");
    expect(textOf(dialog().getAttribute("aria-describedby"))).toBe("This cannot be undone.");
  });

  it("has no description without a message", async () => {
    await ask({});
    expect(dialog().hasAttribute("aria-describedby")).toBe(false);
  });

  it("has the focus on the answer that changes nothing", async () => {
    await ask({});
    expect(document.activeElement?.textContent).toBe("No");
  });

  it.each([
    ["No and Yes", {}, ["No", "Yes"]],
    ["the texts it is given", { yes: "削除する", no: "やめる" }, ["やめる", "削除する"]],
  ])("answers with %s", async (_, texts, shown) => {
    await ask(texts);
    expect(buttons()).toEqual(shown);
  });
});

describe("the answer to a confirm", () => {
  it.each([
    ["yes", "gone"],
    ["no", "kept"],
  ] as const)("hands the value to the reducer of %s", async (say, reducer) => {
    const ran = await ask({ value: { id: "a" } });
    answer(dialog(), say);
    expect(ran).toEqual([{ reducer, payload: { $el: {}, $event: {}, $1: { id: "a" } } }]);
    expect(dialogs()).toEqual([]);
  });

  it("is No for Escape", async () => {
    const ran = await ask({ value: 1 });
    const key = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.activeElement?.dispatchEvent(key);
    expect(ran.map(({ reducer }) => reducer)).toEqual(["kept"]);
  });

  it("hands over nothing where the confirm has no value", async () => {
    const ran = await ask({});
    answer(dialog(), "yes");
    expect(ran[0]?.payload).not.toHaveProperty("$1");
  });
});

it("stands where the styles of its app reach it, in a shadow root too", async () => {
  const shadow = root.attachShadow({ mode: "open" });
  const target = document.createElement("div");
  shadow.append(target);
  await ask({}, target);
  expect(dialogs()).toEqual([]);
  const inside = shadow.querySelector("[data-kumiki-confirm]");
  const key = target.getAttribute("data-kumiki-root");
  expect(inside?.closest("[data-kumiki-root]")?.getAttribute("data-kumiki-root")).toBe(key);
  dispose();
  expect(shadow.querySelector("[data-kumiki-confirm]")).toBeNull();
});
