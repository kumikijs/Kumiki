import {
  type AppShape,
  installAnnouncer,
  installToast,
  mount,
  renderToString,
  type TileNode,
  TOAST_STACK_SELECTOR,
} from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appOf, bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

type MountHandle = ReturnType<typeof mount>;
type Shown = AppShape & { _rerender?: () => void };

const mounted: MountHandle[] = [];

beforeEach(() => {
  document.body.replaceChildren();
  vi.useFakeTimers();
});
afterEach(() => {
  for (const { dispose } of mounted.splice(0)) dispose();
  vi.useRealTimers();
});

const show = (app: AppShape, builtins = [installToast]): MountHandle => {
  const handle = mount(app, freshRoot(), { builtins });
  mounted.push(handle);
  return handle;
};

const emit = (app: AppShape, input: Record<string, unknown>): void => {
  const caps = { has: () => false, provider: () => undefined };
  void app.effects.toast?.invoke(input, caps, new AbortController().signal, () => {});
};

/** What each region says, `undefined` for one that is not in the page. */
const heard = (): Record<"polite" | "urgent", string[] | undefined> => {
  const textsIn = (role: string): string[] | undefined => {
    const region = document.querySelector(`${TOAST_STACK_SELECTOR} [role="${role}"]`);
    return region ? Array.from(region.children, (el) => el.textContent ?? "") : undefined;
  };
  return { polite: textsIn("status"), urgent: textsIn("alert") };
};

const SILENT = { polite: [], urgent: [] };

/** Lets a render be followed, and a text come. */
const soon = (): Promise<unknown> => vi.advanceTimersByTimeAsync(200);

const blank = (): AppShape => appOf(() => ({ kind: "column", children: [] }));

describe("the regions that toasts are read aloud from", () => {
  it("are in the page, empty, from the mount on", () => {
    show(blank());
    expect(heard()).toEqual(SILENT);
  });

  it.each([
    ["info", "polite"],
    ["success", "polite"],
    ["warn", "polite"],
    ["error", "urgent"],
  ])("get the text of a toast of kind %s once it is shown, in the %s one", async (kind, at) => {
    const app = blank();
    show(app);
    emit(app, { kind, text: "Note" });
    expect(heard()).toEqual(SILENT);
    await soon();
    expect(heard()).toEqual({ ...SILENT, [at]: ["Note"] });
  });

  it("get a text that is there already once more, for a toast that says the same", async () => {
    const app = blank();
    show(app);
    emit(app, { kind: "info", text: "Saved" });
    await soon();
    emit(app, { kind: "info", text: "Saved" });
    await soon();
    expect(heard().polite).toEqual(["Saved", "Saved"]);
  });

  it("have a text for a while only, whatever its toast does", async () => {
    const app = blank();
    show(app);
    emit(app, { kind: "error", text: "Failed" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(document.querySelector("[data-kumiki-toast]")?.textContent).toBe("Failed");
    expect(heard()).toEqual(SILENT);
  });

  it("are there until the last app on the page is gone, with nothing of one that is", async () => {
    const [going, staying] = [blank(), blank()];
    const first = show(going);
    const second = show(staying);
    emit(going, { kind: "info", text: "going" });
    emit(staying, { kind: "info", text: "staying" });
    await soon();
    first.dispose();
    expect(heard().polite).toEqual(["staying"]);
    second.dispose();
    expect(document.querySelector(TOAST_STACK_SELECTOR)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a toast tile", () => {
  /** An app that shows `tiles`, and what shows others in it. */
  const showing = async (tiles: TileNode[]): Promise<(tiles: TileNode[]) => Promise<unknown>> => {
    let now = tiles;
    const app: Shown = appOf(() => ({ kind: "column", children: now }));
    show(app, [installAnnouncer]);
    await soon();
    return (next) => {
      now = next;
      app._rerender?.();
      return soon();
    };
  };
  const toast = (text: string, level?: string, props = {}): TileNode => ({
    kind: "toast",
    text,
    ...(level ? { level } : {}),
    props,
  });
  const other: TileNode = { kind: "text", text: "other" };

  it.each([
    ["info", "polite"],
    ["error", "urgent"],
  ])("of kind %s is read from the %s region as it appears", async (level, at) => {
    const draw = await showing([other]);
    expect(heard()).toEqual(SILENT);
    await draw([other, toast("Note", level)]);
    expect(heard()).toEqual({ ...SILENT, [at]: ["Note"] });
  });

  it("is read again as its text changes, and not as something else does", async () => {
    const draw = await showing([toast("1 left")]);
    await draw([toast("1 left"), other]);
    await draw([toast("0 left"), other]);
    expect(heard().polite).toEqual(["1 left", "0 left"]);
  });

  it("is read again as it comes back, and beside one that says the same", async () => {
    const draw = await showing([toast("Saved")]);
    await draw([]);
    await draw([toast("Saved")]);
    await draw([toast("Saved"), toast("Saved")]);
    expect(heard().polite).toEqual(["Saved", "Saved", "Saved"]);
  });

  it.each<[string, (tile: TileNode) => TileNode]>([
    ['with "hidden"', (tile) => ({ ...tile, props: { hidden: true } }) as TileNode],
    ["in a modal that is not open", (tile) => ({ kind: "modal", open: false, children: [tile] })],
  ])("is read once the page shows it, and not %s", async (_, hide) => {
    let resized = (): void => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(tell: () => void) {
          resized = tell;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const draw = await showing([hide(toast("Note"))]);
    await draw([hide(toast("Another note"))]);
    expect(heard()).toEqual(SILENT);
    await draw([toast("Another note")]);
    resized();
    await soon();
    expect(heard().polite).toEqual(["Another note"]);
    vi.unstubAllGlobals();
  });

  it("is left to itself where the program makes it a live region", async () => {
    const draw = await showing([]);
    await draw([toast("Note", "info", { role: "status" })]);
    expect(heard()).toEqual(SILENT);
  });

  it("is no region itself, in the page or in what a server sends", async () => {
    await showing([toast("Note")]);
    const tile = document.querySelector('[data-kumiki-tile="toast"]');
    expect(tile?.hasAttribute("role") || tile?.hasAttribute("aria-live")).toBe(false);
    const routes = [{ pattern: "/", tile: () => toast("Note") }];
    const { html } = await renderToString(bareApp({ routes }), { route: "/" });
    expect(html).toContain('<div data-kumiki-tile="toast">Note</div>');
  });

  it("that the server sent is not read as the app takes the page over", async () => {
    const app = bareApp({ routes: [{ pattern: "/", tile: () => toast("Note") }] });
    const root = freshRoot();
    root.innerHTML = '<div data-kumiki-tile="toast">Note</div>';
    mounted.push(mount(app, root, { builtins: [installAnnouncer], served: true }));
    await soon();
    expect(heard()).toEqual(SILENT);
  });
});
