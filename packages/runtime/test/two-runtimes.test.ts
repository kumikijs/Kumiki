import type * as Runtime from "@kumikijs/runtime";
import type { AppRuntime, AppShape, MountedApp, TileNode, TileProps } from "@kumikijs/runtime";
import * as parts from "@kumikijs/runtime/parts";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { mount } from "../src/embed.ts";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { control, fire, freshRoot, freshTag, typeInto } from "./helpers/dom.ts";
import { sheetNames } from "./helpers/sheets.ts";

/** A copy of the runtime that shares no module with the one an app of these tests carries. */
let host: typeof Runtime;

let root: HTMLElement;
let reports: string[];

beforeAll(async () => {
  vi.resetModules();
  host = await import("@kumikijs/runtime");
  expect(host.mountCore).not.toBe(parts.mountCore);
});

beforeEach(() => {
  root = freshRoot();
  reports = captureConsole("error");
  captureConsole("warn");
});

afterEach(() => {
  expect(reports).toEqual([]);
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** The parts the app of a test carries: every one but the families in `without`. */
function carried(without: readonly ("Input" | "Text" | "Overlay" | "Status")[] = []): AppRuntime {
  const { mountCore, layoutTiles, layoutPatchers, overlayTiles, overlayPatchers } = parts;
  const has = (family: (typeof without)[number]) => !without.includes(family);
  return {
    mountCore,
    reconcileKeyed: parts.reconcileKeyed,
    routing: parts.routing,
    createNavigation: parts.createNavigation,
    tiles: {
      ...layoutTiles,
      ...(has("Text") ? { text: parts.textTile, link: parts.linkTile } : {}),
      ...(has("Input") ? { input: parts.inputTile, button: parts.buttonTile } : {}),
      ...(has("Overlay") ? overlayTiles : {}),
      ...(has("Status") ? parts.statusTiles : {}),
    },
    tilePatchers: {
      ...layoutPatchers,
      ...(has("Text") ? { text: parts.textPatcher, link: parts.linkPatcher } : {}),
      ...(has("Input") ? { input: parts.inputPatcher, button: parts.buttonPatcher } : {}),
      ...(has("Overlay") ? overlayPatchers : {}),
      ...(has("Status") ? parts.statusPatchers : {}),
    },
  };
}

function mounted(app: AppShape, options: Parameters<typeof mount>[2]): MountedApp {
  const handle = mount(app, root, { router: "memory", ...options });
  onTestFinished(() => handle.dispose());
  return app as MountedApp;
}

describe("an app given the renderers of another copy of the runtime than its own", () => {
  /** A bound field with its error, under a link to another page. */
  const formApp = (runtime: AppRuntime, props: TileProps = {}): AppShape => {
    const page = (): TileNode => ({
      kind: "column",
      children: [
        { kind: "link", text: "to the next", to: "/next" },
        { kind: "input", bind: "name", value: String(app.live?.name ?? ""), props },
        { kind: "error", field: "name" },
        { kind: "text", text: `held: ${app.live?.name}` },
      ],
    });
    const app: AppShape = bareApp({
      slots: {
        name: {
          value: "",
          refine: (v) => String(v).length < 4,
          refineKind: "len-lt",
          refineArgs: [4],
        },
      },
      routes: [
        { pattern: "/", tile: page },
        { pattern: "/next", tile: () => ({ kind: "text", text: "the next page" }) },
      ],
      runtime,
    });
    return app;
  };
  const cases: [string, () => Parameters<typeof mount>[2]][] = [
    [
      "with their patchers",
      () => ({ tilePatchers: { ...host.textPatchers, ...host.inputPatchers } }),
    ],
    ["without their patchers", () => ({})],
  ];

  it.each(cases)("writes what is typed into a field, %s", (_name, more) => {
    const app = mounted(formApp(carried()), {
      tiles: { ...host.textTiles, ...host.inputTiles },
      ...more(),
    });
    typeInto(control<HTMLInputElement>(root, "input"), "ada");
    expect(app.live.name).toBe("ada");
    expect(root.textContent).toContain("held: ada");
    typeInto(control<HTMLInputElement>(root, "input"), "eve");
    expect(root.textContent).toContain("held: eve");
  });

  it.each(cases)("follows a link in the app, %s", (_name, more) => {
    mounted(formApp(carried()), { tiles: { ...host.textTiles, ...host.inputTiles }, ...more() });
    control(root, "a").click();
    expect(root.textContent).toBe("the next page");
  });

  it.each<[string, () => Parameters<typeof mount>[2]]>([
    ["the field", () => ({ tiles: host.inputTiles, tilePatchers: host.inputPatchers })],
    ["the error", () => ({ tiles: host.statusTiles, tilePatchers: host.statusPatchers })],
  ])("says what a field was refused for, where the copy draws %s", (_name, options) => {
    mounted(formApp(carried()), options());
    typeInto(control<HTMLInputElement>(root, "input"), "adam");
    expect(control(root, '[data-kumiki-tile="error"]').textContent).toBe(
      "Must be less than 4 characters",
    );
  });

  it("runs the handlers a field has now, and not those it was drawn with", () => {
    const heard: string[] = [];
    let drawn = "";
    const app: AppShape = bareApp({
      root: () => {
        const now = drawn;
        return {
          kind: "input",
          value: now,
          props: { onInput: () => void heard.push(now) } as TileProps,
        };
      },
      runtime: carried(),
    });
    const { _rerender } = mounted(app, { tiles: host.inputTiles });
    drawn = "again";
    _rerender();
    fire(control(root, "input"), "input");
    expect(heard).toEqual(["again"]);
  });

  /** An app whose page is `page` of what `draw` last set. */
  function redrawn<T>(
    first: T,
    page: (now: T) => TileNode,
  ): { app: AppShape; draw: (now: T) => void } {
    let now = first;
    const app: AppShape = bareApp({ root: () => page(now), runtime: carried() });
    return {
      app,
      draw(next) {
        now = next;
        app._rerender?.();
      },
    };
  }

  it("keeps the children of an open modal in its content as they come", () => {
    const { app, draw } = redrawn(["a"], (names) => ({
      kind: "modal",
      open: true,
      children: names.map((text) => ({ kind: "text", text, key: text })),
    }));
    mounted(app, { tiles: host.overlayTiles, tilePatchers: host.overlayPatchers });
    const content = control(root, '[data-kumiki-tile="modal-content"]');
    draw(["a", "b", "c"]);
    expect(control(root, '[data-kumiki-tile="modal"]').children).toHaveLength(1);
    expect([...content.children].map((el) => el.textContent)).toEqual(["a", "b", "c"]);
  });

  it("gives a box's own attributes to its control", () => {
    const { app, draw } = redrawn("one", (id) => ({
      kind: "check",
      checked: false,
      props: { id, test_id: id } as TileProps,
    }));
    mounted(app, { tiles: host.inputTiles, tilePatchers: host.inputPatchers });
    draw("two");
    expect(control(root, "input").dataset.kumikiTest).toBe("two");
    expect(control(root, "label").dataset.kumikiTest).toBeUndefined();
  });

  it("has the styles of a surface in the shadow root it is mounted in", () => {
    const shadow = document.createElement("div").attachShadow({ mode: "open" });
    document.body.append(shadow.host);
    const inside = shadow.appendChild(document.createElement("div"));
    const { app } = redrawn(true, (open) => ({ kind: "modal", open, children: [] }));
    const { dispose } = mount(app, inside, { router: "memory", tiles: host.overlayTiles });
    const has = (tree: Document | ShadowRoot): boolean =>
      sheetNames(tree).includes("kumiki-surface");
    expect([has(shadow), has(document)]).toEqual([true, false]);
    dispose();
    expect(has(shadow)).toBe(false);
  });

  it("draws a tile again where its patcher declines", () => {
    const { app, draw } = redrawn(1 as 1 | 2, (level) => ({
      kind: "heading",
      text: "a title",
      props: { level } as TileProps,
    }));
    mounted(app, { tiles: host.textTiles, tilePatchers: host.textPatchers });
    draw(2);
    expect(root.innerHTML).toContain("<h2");
  });
});

describe("two apps with a copy of the runtime each and a theme on one host", () => {
  it.each([[[0, 1]], [[1, 0]]])("give the host back as it was, disposed as %j", (order) => {
    const page = freshRoot();
    page.style.background = "red";
    const themed = (bg: string): AppShape =>
      bareApp({
        themes: { Own: { colors: { bg } } },
        themeName: "Own",
        root: () => ({ kind: "text", text: "shown" }),
        runtime: { ...carried(), theming: parts.theming },
      });
    const { runtime: _, ...bare } = themed("#445566");
    const at = (): HTMLElement => page.appendChild(document.createElement("div"));
    const handles = [
      mount(themed("#112233"), at(), { router: "memory", styleHost: page }),
      host.mount(bare, at(), { router: "memory", styleHost: page }),
    ];
    expect(page.style.background).not.toBe("red");
    for (const i of order) handles[i]?.dispose();
    expect(page.style.background).toBe("red");
  });
});

describe("an element another copy of the runtime than the app's own defines", () => {
  it("has the app hear of what the page did while it was out of it", () => {
    const heard: string[] = [];
    const app: AppShape = bareApp({
      reducers: [
        lifecycleReducer("app.online", () => {
          heard.push("online");
          return { slots: {}, emits: [] };
        }),
      ],
      root: () => ({ kind: "text", text: "shown" }),
      runtime: { ...carried(), listenPageEvents: parts.listenPageEvents },
    });
    const tag = freshTag();
    host.defineKumikiElement(tag, app);
    const el = root.appendChild(document.createElement(tag));
    el.remove();
    window.dispatchEvent(new Event("online"));
    expect(heard).toEqual([]);
    root.append(el);
    expect(heard).toEqual(["online"]);
  });
});

describe("an episode logger of another copy of the runtime than the app's own", () => {
  it("records no key typed into the field of a volatile slot", () => {
    const app: AppShape = bareApp({
      slots: { code: { value: "", volatile: true } },
      reducers: [
        {
          name: "heard",
          event: { kind: "ui", ev: "input" },
          selector: { tile: "Code" },
          apply: () => ({ slots: {}, emits: [] }),
        },
      ],
      root: () => ({
        kind: "input",
        bind: "code",
        value: String(app.live?.code ?? ""),
        props: {
          _volatile: true,
          onKeyDown: (el: Record<string, unknown>) => (app as MountedApp)._dispatch("heard", el),
        } as TileProps,
      }),
      runtime: carried(),
    });
    const episodeLogger = host.createEpisodeLogger();
    mounted(app, { episodeLogger });
    control(root, "input").dispatchEvent(
      new KeyboardEvent("keydown", { key: "$", code: "Digit4", shiftKey: true, bubbles: true }),
    );
    const text = "[volatile]";
    const hidden = { key: text, code: text, shift: text, alt: text, ctrl: false, meta: false };
    expect(episodeLogger.list().map((ep) => ep.trigger.payload)).toEqual([
      { $el: hidden, $event: hidden },
    ]);
  });
});
