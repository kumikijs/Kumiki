import {
  type AppRuntime,
  type AppShape,
  type BuiltinInstaller,
  defineKumikiElement,
  hydrate,
  type MountedApp,
  type MountOptions,
  mount,
  renderToString,
  type TileRenderer,
} from "@kumikijs/runtime";
import * as parts from "@kumikijs/runtime/parts";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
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

const starts: [string, Start][] = [
  ["mount", (app) => mountIn(app)],
  [
    "hydrate",
    async (app) => {
      const rendered = await renderToString(app);
      delete app.live;
      root.innerHTML = rendered.html;
      const handle = hydrate(app, root, rendered);
      onTestFinished(() => handle.dispose());
    },
  ],
  [
    "defineKumikiElement",
    (app) => {
      const tag = freshTag();
      defineKumikiElement(tag, app);
      root.append(document.createElement(tag));
      onTestFinished(() => root.replaceChildren());
    },
  ],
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

  it("does not keep a build without the full runtime from mounting one that carries its own", () => {
    vi.stubGlobal("__KUMIKI_FULL_RUNTIME__", false);
    mountIn(headingless());
    expect(root.textContent).toBe("a text, a heading");
  });
});
