import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AppShape, mountCore } from "../src/core.ts";
import { httpFetch } from "../src/effects-http.ts";
import {
  sessionClear,
  sessionRead,
  sessionWrite,
  storageClear,
  storageRead,
  storageWrite,
} from "../src/effects-storage.ts";
import { installToast } from "../src/effects-toast.ts";
import {
  _stdlib,
  builtinEffects,
  sessionClear as indexSessionClear,
  storageClear as indexStorageClear,
  mount,
  mountCore as mountWithEveryPart,
} from "../src/index.ts";
import { routeEvents } from "../src/route-events.ts";
import { createNavigation, routing } from "../src/router.ts";
import * as _stdlibCore from "../src/stdlib.ts";
import { _stdlibTest } from "../src/testkit.ts";
import { trackTileEvents } from "../src/tile-events.ts";
import { collectionTiles } from "../src/tiles-collection.ts";
import { inputTiles } from "../src/tiles-input.ts";
import { layoutTiles } from "../src/tiles-layout.ts";
import { textTiles } from "../src/tiles-text.ts";
import { bareApp, lifecycleReducer, userTile } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

const appOf = (partial: Partial<AppShape>): AppShape =>
  bareApp({ routes: [], themes: {}, themeName: null, motions: {}, ...partial });

let target: HTMLElement;
beforeEach(() => {
  target = freshRoot();
});
afterEach(() => {
  target.remove();
});

describe("mountCore with explicit tile registries", () => {
  it("renders an app using only the registered tile modules", () => {
    const app = appOf({
      root: () => ({
        kind: "column",
        children: [{ kind: "text", text: "Count: 0" }],
      }),
    });
    const handle = mountCore(app, target, { tiles: { ...layoutTiles, ...textTiles } });
    expect(target.textContent).toContain("Count: 0");
    expect(target.querySelector('[data-kumiki-tile="column"]')).not.toBeNull();
    handle.dispose();
  });

  it("dispatches reducers through registered input tiles", () => {
    const app = appOf({
      slots: { n: { value: 0 } },
      reducers: [
        {
          name: "inc",
          selector: { tile: "button" },
          event: { kind: "ui", ev: "click" },
          apply: (slots) => ({ slots: { n: (slots.n as number) + 1 }, emits: [] }),
        },
      ],
    });
    app.root = () => ({
      kind: "column",
      children: [
        { kind: "text", text: `n=${(app.live?.n as number) ?? 0}` },
        {
          kind: "button",
          text: "inc",
          props: {
            onClick: () => {
              (
                app as AppShape & { _dispatch?: (n: string, el: Record<string, unknown>) => void }
              )._dispatch?.("inc", {});
            },
          },
        },
      ],
    });
    const handle = mountCore(app, target, {
      tiles: { ...layoutTiles, ...textTiles, ...inputTiles },
    });
    expect(target.textContent).toContain("n=0");
    (target.querySelector("button") as HTMLButtonElement).click();
    expect(target.textContent).toContain("n=1");
    handle.dispose();
  });

  it("renders a visible fallback (and reports) for an unregistered tile kind", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = appOf({
      root: () => ({ kind: "column", children: [{ kind: "text", text: "hello" }] }),
    });
    const handle = mountCore(app, target, { tiles: { ...layoutTiles } });
    expect(target.textContent).toContain("hello");
    expect(errors).toHaveBeenCalledWith(expect.stringContaining("no renderer registered"));
    errors.mockRestore();
    handle.dispose();
  });
});

describe("mountCore's parts", () => {
  const announcing = (): AppShape =>
    appOf({
      caps: ["log.write"],
      slots: { said: { value: false } },
      reducers: [
        {
          name: "say",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: { said: true }, emits: [{ effect: "log", args: ["hi"] }] }),
        },
      ],
      root: () => ({ kind: "text", text: "app" }),
    });
  const say = (app: AppShape): void =>
    (app as AppShape & { _dispatch: (n: string, el: unknown) => void })._dispatch("say", {});

  it("names the effect a reducer emitted when the core was handed no effects", () => {
    const app = announcing();
    const handle = mountCore(app, target, { tiles: textTiles });
    expect(() => say(app)).toThrow('"log" was emitted in a build without effects');
    expect(app.live?.said).toBe(true);
    handle.dispose();
  });

  it("renders keyed children again, and says why, when the core was handed no keyed pass", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = announcing();
    app.root = () => ({
      kind: "column",
      children: [{ kind: "text", text: app.live?.said ? "after" : "before", key: "only" }],
    });
    for (const r of app.reducers) r.apply = () => ({ slots: { said: true }, emits: [] });
    const handle = mountCore(app, target, { tiles: { ...layoutTiles, ...textTiles } });
    say(app);
    expect(target.textContent).toBe("after");
    expect(errors.mock.calls.flat().map(String).join()).toContain(
      'a "column" has keyed children in a build without keyed reconciling',
    );
    errors.mockRestore();
    handle.dispose();
  });

  /** An app whose one user tile `Panel` is on screen, counting the runs of its `tile.mount` reducer. */
  const panelled = (): AppShape =>
    appOf({
      slots: { mounts: { value: 0 } },
      reducers: [
        lifecycleReducer('tile.mount("Panel")', (slots) => ({
          slots: { mounts: (slots.mounts as number) + 1 },
          emits: [],
        })),
      ],
      root: () => userTile("Panel"),
    });
  const panelTiles = { ...layoutTiles, ...textTiles };

  it("runs a `tile.mount` reducer when the core was handed the tile events", () => {
    const app = panelled();
    const handle = mountCore(app, target, { tiles: panelTiles, trackTileEvents });
    expect(app.live?.mounts).toBe(1);
    handle.dispose();
  });

  it("renders the app, and runs no `tile.mount` reducer, when it was handed none", () => {
    const app = panelled();
    const handle = mountCore(app, target, { tiles: panelTiles });
    expect(target.textContent).toBe("Panel");
    expect(app.live?.mounts).toBe(0);
    handle.dispose();
  });

  /** An app of one page at `/`, whose render throws until its `route.error` reducer has run. */
  const paged = (): AppShape => {
    const app = appOf({
      slots: { entered: { value: 0 }, recovered: { value: false } },
      reducers: [
        lifecycleReducer('route.enter("/")', (slots) => ({
          slots: { entered: (slots.entered as number) + 1 },
          emits: [],
        })),
        lifecycleReducer('route.error("/")', () => ({ slots: { recovered: true }, emits: [] })),
      ],
    });
    app.routes = [
      {
        pattern: "/",
        tile: () => {
          if (app.live?.broken && !app.live.recovered) throw new Error("page broke");
          return { kind: "text", text: app.live?.recovered ? "recovered" : "page" };
        },
      },
    ];
    return app;
  };

  it("runs a `route.enter` reducer when the core was handed the route events", () => {
    const app = paged();
    const handle = mountCore(app, target, { tiles: textTiles, routeEvents });
    expect(app.live?.entered).toBe(1);
    handle.dispose();
  });

  it("renders the page, and runs no `route.enter` reducer, when it was handed none", () => {
    const app = paged();
    const handle = mountCore(app, target, { tiles: textTiles });
    expect(target.textContent).toBe("page");
    expect(app.live?.entered).toBe(0);
    handle.dispose();
  });

  it("hands a render's panic to the page's `route.error` reducer only with the route events", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = (): AppShape => {
      const app = paged();
      app.slots.broken = { value: true };
      return app;
    };
    const withEvents = broken();
    const handled = mountCore(withEvents, target, { tiles: textTiles, routeEvents });
    expect(withEvents.live?.recovered).toBe(true);
    expect(target.textContent).toBe("recovered");
    handled.dispose();

    const without = broken();
    const unhandled = mountCore(without, target, { tiles: textTiles });
    expect(without.live?.recovered).toBe(false);
    expect(target.textContent).toContain("page broke");
    unhandled.dispose();
    errors.mockRestore();
  });

  it("are all brought by the package's own mountCore", async () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});
    const app = announcing();
    const handle = mountWithEveryPart(app, target, { tiles: textTiles });
    say(app);
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith("[kumiki]", "hi"));
    logged.mockRestore();
    handle.dispose();

    const tiled = panelled();
    const tiledHandle = mountWithEveryPart(tiled, target, { tiles: panelTiles });
    expect(tiled.live?.mounts).toBe(1);
    tiledHandle.dispose();

    const routed = paged();
    const routedHandle = mountWithEveryPart(routed, target, { tiles: textTiles });
    expect(routed.live?.entered).toBe(1);
    routedHandle.dispose();
  });
});

describe("mountCore routing seam", () => {
  it("works without the router module for a routeless app (no nav effects registered)", () => {
    const app = appOf({
      root: () => ({ kind: "column", children: [{ kind: "text", text: "no routes" }] }),
    });
    const handle = mountCore(app, target, { tiles: { ...layoutTiles, ...textTiles } });
    expect(target.textContent).toContain("no routes");
    expect(app.effects.navigate).toBeUndefined();
    expect(app.effects["navigate-back"]).toBeUndefined();
    handle.dispose();
  });

  it("routes + navigate effect work when the routing module is passed", () => {
    const app = appOf({
      caps: ["nav.push"],
      routes: [
        { pattern: "/", tile: () => ({ kind: "text", text: "home" }) },
        { pattern: "/about", tile: () => ({ kind: "text", text: "about" }) },
      ],
      reducers: [
        {
          name: "go",
          event: { kind: "ui", ev: "click" },
          apply: (slots) => ({
            slots,
            emits: [{ effect: "navigate", args: [{ path: "/about" }] }],
          }),
        },
      ],
    });
    const handle = mountCore(app, target, {
      tiles: { ...layoutTiles, ...textTiles },
      createNavigation,
      routing,
      router: "memory",
    });
    expect(app.effects.navigate).toBeDefined();
    expect(target.textContent).toContain("home");
    (app as AppShape & { _navigate?: (p: string) => void })._navigate?.("/about");
    expect(target.textContent).toContain("about");
    handle.dispose();
  });
});

describe("builtin effect modules", () => {
  it("installToast registers the toast effect behind notification.show", async () => {
    const app = appOf({ caps: ["notification.show"] });
    const handle = mountCore(app, target, {
      tiles: { ...layoutTiles, ...textTiles },
      builtins: [installToast],
    });
    expect(app.effects.toast).toBeDefined();
    const res = await app.effects.toast?.invoke(
      { text: "hi" },
      { has: () => true, provider: () => undefined },
      new AbortController().signal,
      () => {},
    );
    expect(res?.kind).toBe("ok");
    handle.dispose();
  });

  it("storage effects round-trip through localStorage as Option values", async () => {
    const w = await storageWrite({ key: "k71", value: { a: 1 } });
    expect(w.kind).toBe("ok");
    const r = await storageRead({ key: "k71" });
    expect(r).toEqual({ kind: "ok", value: { _tag: "Some", _0: { a: 1 } } });
    const miss = await storageRead({ key: "k71-missing" });
    expect(miss).toEqual({ kind: "ok", value: { _tag: "None" } });
  });

  it("session effects round-trip through sessionStorage as Option values", async () => {
    const w = await sessionWrite({ key: "k84", value: { b: 2 } });
    expect(w.kind).toBe("ok");
    const r = await sessionRead({ key: "k84" });
    expect(r).toEqual({ kind: "ok", value: { _tag: "Some", _0: { b: 2 } } });
    const miss = await sessionRead({ key: "k84-missing" });
    expect(miss).toEqual({ kind: "ok", value: { _tag: "None" } });
  });

  it("session effects are isolated from localStorage (different backing stores)", async () => {
    await storageWrite({ key: "iso", value: "from-local" });
    await sessionWrite({ key: "iso", value: "from-session" });
    expect(await storageRead({ key: "iso" })).toEqual({
      kind: "ok",
      value: { _tag: "Some", _0: "from-local" },
    });
    expect(await sessionRead({ key: "iso" })).toEqual({
      kind: "ok",
      value: { _tag: "Some", _0: "from-session" },
    });
  });

  it("a read whose Decoder.Json check refuses the value is an err naming where", async () => {
    // What codegen passes for `Decoder.Json(T)` when `T` carries a predicate.
    const check = (v: unknown) =>
      (v as { id?: unknown }).id === "ok"
        ? { kind: "ok", value: v }
        : { kind: "err", value: { kind: "len-lt", args: [3], path: ["id"] as const } };
    await storageWrite({ key: "dec", value: { id: "nope" } });
    await sessionWrite({ key: "dec", value: { id: "ok" } });
    expect(await storageRead({ key: "dec", decode: check })).toEqual({
      kind: "err",
      value: "decode failed: len-lt(3) at .id",
    });
    expect(await sessionRead({ key: "dec", decode: check })).toEqual({
      kind: "ok",
      value: { _tag: "Some", _0: { id: "ok" } },
    });
  });

  it.each([
    ["storage", storageWrite, storageRead],
    ["session", sessionWrite, sessionRead],
  ])("a %s read hands its Decoder.Json check the stored value, and delivers what it read", async (_, write, read) => {
    await write({ key: "dec-read", value: { id: "ok", note: "x" } });
    const id = { id: "ok" };
    const given: unknown[] = [];
    const keepId = (v: unknown) => {
      given.push(v);
      return { kind: "ok", value: id };
    };
    const got = await read({ key: "dec-read", decode: keepId });
    expect(given).toStrictEqual([{ id: "ok", note: "x" }]);
    expect(got).toStrictEqual({ kind: "ok", value: { _tag: "Some", _0: id } });
    expect((got.value as { _0: unknown })._0).toBe(id);
  });

  it("builtinEffects (index) aliases the granular effect exports", () => {
    expect(builtinEffects.storageRead).toBe(storageRead);
    expect(builtinEffects.storageWrite).toBe(storageWrite);
    expect(builtinEffects.sessionRead).toBe(sessionRead);
    expect(builtinEffects.sessionWrite).toBe(sessionWrite);
    expect(storageClear).toBeTypeOf("function");
    expect(sessionClear).toBeTypeOf("function");
    expect(builtinEffects.storageClear).toBe(storageClear);
    expect(builtinEffects.sessionClear).toBe(sessionClear);
    // The monolith path resolves codegen's bare handler names against the
    // index's top-level exports, so the clears must be there too.
    expect(indexStorageClear).toBe(storageClear);
    expect(indexSessionClear).toBe(sessionClear);
    expect(builtinEffects.httpFetch).toBe(httpFetch);
  });
});

describe("index.ts back-compat assembly", () => {
  it("full mount renders tiles from every family without explicit registries", () => {
    const app = appOf({
      root: () => ({
        kind: "column",
        children: [
          { kind: "text", text: "full" },
          {
            kind: "table",
            children: [
              {
                kind: "table-body",
                children: [
                  {
                    kind: "table-row",
                    children: [{ kind: "table-cell", children: [{ kind: "text", text: "cell" }] }],
                  },
                ],
              },
            ],
          },
          { kind: "modal", open: true, children: [{ kind: "text", text: "in-modal" }] },
        ],
      }),
    });
    const handle = mount(app, target);
    expect(target.querySelector("table")).not.toBeNull();
    expect(target.textContent).toContain("cell");
    expect(target.textContent).toContain("in-modal");
    expect(app.effects.navigate).toBeDefined();
    expect(app.effects.toast).toBeDefined();
    handle.dispose();
  });

  it("merged _stdlib carries both prod and test-harness helpers", () => {
    expect(_stdlib.listHead).toBe(_stdlibCore.listHead);
    expect(_stdlib.runReducerTest).toBe(_stdlibTest.runReducerTest);
    expect(typeof _stdlib.runReducerTestFlow).toBe("function");
    expect(typeof _stdlib.wild).toBe("function");
    expect((_stdlibCore as Record<string, unknown>).runReducerTest).toBeUndefined();
  });

  it("collectionTiles cover the table family; layout stays table-free", () => {
    expect(Object.keys(collectionTiles)).toEqual(
      expect.arrayContaining(["list", "list-item", "table", "table-row", "table-cell"]),
    );
    expect(layoutTiles).not.toHaveProperty("table");
    expect(layoutTiles).not.toHaveProperty("modal");
  });
});
