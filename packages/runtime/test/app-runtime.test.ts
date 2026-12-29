import {
  type AppRuntime,
  type AppShape,
  type BuiltinInstaller,
  defineKumikiElement,
  hydrate,
  inputTiles,
  type MountedApp,
  type MountOptions,
  mount,
  renderToString,
  type TileNode,
  type TileProps,
  type TileRenderer,
  type TileRenderers,
  textTiles,
} from "@kumikijs/runtime";
import * as parts from "@kumikijs/runtime/parts";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import * as embed from "../src/embed.ts";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot, freshTag } from "./helpers/dom.ts";

/** An app that shows a text and a heading, with a runtime that renders no heading. */
function headingless(runtime: Partial<AppRuntime> = {}): AppShape {
  return bareApp({
    root: () => ({
      kind: "column",
      children: [
        { kind: "text", text: "a text, " },
        { kind: "heading", text: "a heading" },
      ],
    }),
    runtime: {
      mountCore: parts.mountCore,
      tiles: { ...parts.layoutTiles, text: parts.textTile },
      tilePatchers: { ...parts.layoutPatchers, text: parts.textPatcher },
      ...runtime,
    },
  });
}

let root: HTMLElement;
let errors: string[];

beforeEach(() => {
  root = freshRoot();
  errors = captureConsole("error");
});

afterEach(() => {
  root.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NO_HEADING = '[kumiki] no renderer registered for tile kind "heading"';

/** Mounts `app` in the test's root until the test ends. */
function mountIn(app: AppShape, options?: MountOptions): void {
  const handle = mount(app, root, options);
  onTestFinished(() => handle.dispose());
}

type Start = (app: AppShape) => Promise<void> | void;

const startsOf = (api: typeof embed): [string, Start][] => [
  [
    "mount",
    (app) => {
      const handle = api.mount(app, root);
      onTestFinished(() => handle.dispose());
    },
  ],
  [
    "hydrate",
    async (app) => {
      const rendered = await renderToString(app);
      delete app.live;
      root.innerHTML = rendered.html;
      const handle = api.hydrate(app, root, rendered);
      onTestFinished(() => handle.dispose());
    },
  ],
  [
    "defineKumikiElement",
    (app) => {
      const tag = freshTag();
      api.defineKumikiElement(tag, app);
      root.append(document.createElement(tag));
      onTestFinished(() => root.replaceChildren());
    },
  ],
];

const starts = [
  ...startsOf({ mount, hydrate, defineKumikiElement }).map(
    ([name, start]) => [`${name} of the package`, start] as const,
  ),
  ...startsOf(embed).map(
    ([name, start]) => [`${name} of a module that holds its app`, start] as const,
  ),
];

describe.each(starts)("an app that carries its runtime, started by %s", (_name, start) => {
  it("has the parts of that runtime and no others", async () => {
    await start(headingless());
    expect(root.textContent).toBe("a text, a heading");
    expect(errors).toEqual([NO_HEADING]);
  });

  it("is mounted by that runtime's core", async () => {
    const mountCore = vi.fn(parts.mountCore);
    const app = headingless({ mountCore });
    await start(app);
    expect(mountCore.mock.calls.map(([mounted]) => mounted)).toEqual([app]);
  });
});

describe("what a host gives `mount` beside the runtime the app carries", () => {
  it("renders a tile the app's runtime does not, and one it does in its place", () => {
    const shout: TileRenderer = (node) => {
      const el = document.createElement("strong");
      el.textContent = String((node as { text: unknown }).text).toUpperCase();
      return el;
    };
    mountIn(headingless(), { tiles: { heading: parts.headingTile, text: shout } });
    expect(root.querySelector("strong")?.textContent).toBe("A TEXT, ");
    expect(root.querySelector("h1")?.textContent).toBe("a heading");
    expect(errors).toEqual([]);
  });

  it("installs its effects after the app's", () => {
    const installed: string[] = [];
    const installer =
      (name: string): BuiltinInstaller =>
      () =>
        void installed.push(name);
    mountIn(headingless({ builtins: [installer("the app's")] }), {
      builtins: [installer("the host's")],
    });
    expect(installed).toEqual(["the app's", "the host's"]);
  });

  it("routes by the host's routing in place of the app's", () => {
    const page = (text: string) => () => ({ kind: "text" as const, text });
    const app: AppShape = {
      ...headingless({ createNavigation: parts.createNavigation, routing: parts.routing }),
      routes: [
        { pattern: "/a", tile: page("page a") },
        { pattern: "/b", tile: page("page b") },
      ],
    };
    const createRouter = vi.fn(parts.routing.createRouter);
    mountIn(app, {
      router: "memory",
      initialPath: "/b",
      routing: { ...parts.routing, createRouter },
    });
    expect(createRouter).toHaveBeenCalledOnce();
    expect((app as MountedApp).live?.route).toMatchObject({ pattern: "/b" });
    expect(root.textContent).toBe("page b");
  });
});

describe("what a host's renderer draws with a part of the runtime the app does not use", () => {
  /** Mounts an app with a `card`, which a host's renderer draws as a box around `drawn`. */
  function mountCard(drawn: TileNode, given: MountOptions = {}): HTMLElement {
    const card: TileRenderer = (_node, ctx) => ctx.render({ kind: "box", children: [drawn] });
    const app: AppShape = {
      ...headingless(),
      root: () => ({ kind: "card" }) as unknown as TileNode,
      routes: [],
    };
    mountIn(app, {
      ...given,
      tiles: { ...textTiles, ...inputTiles, card } as TileRenderers,
    });
    return root.querySelector<HTMLElement>("[data-kumiki-tile=box] > *") ?? expect.fail("no card");
  }

  const input = (props: TileProps): TileNode => ({ kind: "input", props }) as TileNode;

  it.each<{
    what: string;
    drawn: TileNode;
    part: string;
    given: MountOptions;
    has: (el: HTMLElement) => boolean;
  }>([
    {
      what: "auto-focus",
      drawn: input({ auto_focus: true }),
      part: "startAutoFocus",
      given: { startAutoFocus: parts.startAutoFocus },
      has: (el) => document.activeElement === el,
    },
    {
      what: "transition",
      drawn: input({ transition: "fade" }),
      part: "motion",
      given: { motion: parts.motion },
      has: (el) => el.classList.contains("kumiki-anim-fade"),
    },
    {
      what: "motion",
      drawn: input({ motion: "pulse" }),
      part: "motion",
      given: { motion: parts.motion },
      has: (el) => el.classList.contains("kumiki-motion-pulse"),
    },
    {
      what: ":hover",
      drawn: input({ ":hover": { bg: "red" } }),
      part: "applyStateStyles",
      given: { applyStateStyles: parts.applyStateStyles },
      has: (el) => el.dataset.kumikiState !== undefined,
    },
    {
      what: "hidden",
      drawn: input({ hidden: true }),
      part: "breakpointStyles",
      given: { breakpointStyles: parts.breakpointStyles },
      has: (el) => getComputedStyle(el).display === "none",
    },
    {
      what: "max-w",
      drawn: input({ max_w: { base: "1px", sm: "2px" } }),
      part: "breakpointStyles",
      given: { breakpointStyles: parts.breakpointStyles },
      has: (el) => getComputedStyle(el).maxWidth === "2px",
    },
  ])("says once that $what needs `$part`, and does it when given that", ({
    what,
    drawn,
    part,
    given,
    has,
  }) => {
    expect(has(mountCard({ kind: "row", children: [drawn, drawn] }).lastChild as HTMLElement)).toBe(
      false,
    );
    expect(errors).toEqual([
      `[kumiki] "${what}" of a tile "input" has no effect: the runtime this app carries has no \`${part}\`. Give \`mount\` the one that "@kumikijs/runtime/parts" exports.`,
    ]);

    root.replaceChildren();
    errors.length = 0;
    expect(has(mountCard(drawn, given))).toBe(true);
    expect(errors).toEqual([]);
  });

  it("says nothing of a prop that is off", () => {
    mountCard(input({ auto_focus: false }));
    expect(errors).toEqual([]);
  });

  describe("a control it draws again", () => {
    const { keepFocus } = parts;
    const drawInput: TileRenderer = () => document.createElement("input");

    /** Mounts it, goes into it and renders `tick` times; answers whether it has the focus then. */
    function focusedAfter(ticks: number, given: MountOptions = {}): boolean {
      let n = 0;
      const app = {
        ...headingless(),
        root: () => ({ kind: "field", n }) as unknown as TileNode,
        routes: [],
      } as AppShape;
      mountIn(app, { ...given, tiles: { field: drawInput } as Partial<TileRenderers> });
      root.querySelector("input")?.focus();
      while (n < ticks) {
        n += 1;
        app._rerender?.();
      }
      return document.activeElement === root.querySelector("input");
    }

    it("loses the focus without `keepFocus`, which is said once", () => {
      expect(focusedAfter(2)).toBe(false);
      expect(errors).toEqual([
        '[kumiki] a render drew a <input> again or moved it, and it lost the focus: the runtime this app carries has no `keepFocus`. Give `mount` the one that "@kumikijs/runtime/parts" exports.',
      ]);
    });

    it("has it still when given that", () => {
      expect(focusedAfter(2, { keepFocus })).toBe(true);
      expect(errors).toEqual([]);
    });
  });

  describe("a link", () => {
    const link: TileNode = { kind: "link", to: "/about", text: "about" };
    const click = (el: HTMLElement): MouseEvent => {
      const event = new MouseEvent("click", { bubbles: true, cancelable: true });
      el.dispatchEvent(event);
      return event;
    };

    it("is left to the browser, which is said, where the app does not route", () => {
      const warnings = captureConsole("warn");
      let leftToTheBrowser: boolean | undefined;
      const a = mountCard(link);
      a.addEventListener("click", (e) => {
        leftToTheBrowser = !e.defaultPrevented;
        e.preventDefault();
      });
      click(a);
      expect(leftToTheBrowser).toBe(true);
      expect(warnings).toEqual([
        'kumiki: link "about" -> "/about" loads a page: the runtime this app carries has no `createNavigation` and `routing` to follow it in place. Give `mount` the ones that "@kumikijs/runtime/parts" exports.',
      ]);
    });

    it("is followed in the app where the host gives it what routes", () => {
      const { createNavigation, routing } = parts;
      const a = mountCard(link, { createNavigation, routing, router: "memory" });
      expect(click(a).defaultPrevented).toBe(true);
    });
  });
});

describe("an app that carries no runtime", () => {
  const written = (): AppShape => {
    const { runtime: _, ...app } = headingless();
    return app;
  };

  it.each([
    ["nothing says whether the build has the full runtime", undefined],
    ["the build has the full runtime", true],
  ])("is mounted with every part when %s", (_when, flag) => {
    if (flag !== undefined) vi.stubGlobal("__KUMIKI_FULL_RUNTIME__", flag);
    mountIn(written());
    expect(root.querySelector("h1")?.textContent).toBe("a heading");
    expect(errors).toEqual([]);
  });

  it("is refused, saying how to bring the full runtime, by a build that left it out", () => {
    vi.stubGlobal("__KUMIKI_FULL_RUNTIME__", false);
    expect(() => mount(written(), root)).toThrow(/`__KUMIKI_FULL_RUNTIME__`/);
    expect(root.childNodes).toHaveLength(0);
  });

  it("is refused by the `mount` of a module that holds another app", () => {
    expect(() => embed.mount(written(), root)).toThrow(/carries no `runtime`/);
    expect(root.childNodes).toHaveLength(0);
  });

  it("does not keep a build without the full runtime from mounting one that carries its own", () => {
    vi.stubGlobal("__KUMIKI_FULL_RUNTIME__", false);
    mountIn(headingless());
    expect(root.textContent).toBe("a text, a heading");
  });
});
