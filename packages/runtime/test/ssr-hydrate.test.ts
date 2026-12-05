import type { AppShape, MountedApp, MountOptions } from "@kumikijs/runtime";
import { createEpisodeLogger, hydrate, mount, renderToString } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lifecycleReducer } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { memoryStorage } from "./helpers/episode-apps.ts";
import { userApp, userProvider } from "./helpers/ssr-user-app.ts";

function makeApp(): AppShape {
  return userApp([
    {
      name: "started",
      event: { kind: "lifecycle", name: "app.start" },
      apply: () => ({ slots: {}, emits: [] }),
    },
  ]);
}

/** Render `app` on the server, then forget the state that pass left, as a fresh client would. */
async function serverRendered(app: AppShape, provider = userProvider()) {
  const rendered = await renderToString(app, { providers: { "http.get": provider } });
  delete app.live;
  return rendered;
}

type Rendered = Awaited<ReturnType<typeof serverRendered>>;

/** `rendered` with its snapshot stamped `kumiki`, as a server on another version would send it. */
function versioned(rendered: Rendered, kumiki: unknown): Rendered {
  return { ...rendered, snapshot: { ...rendered.snapshot, kumiki: kumiki as 1 } };
}

describe("hydrate", () => {
  let target: HTMLElement;

  beforeEach(() => {
    target = freshRoot();
  });

  afterEach(() => {
    target.remove();
  });

  it("places the SSR bootstrap as app.episodes()[0] and app.start as [1]", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    const handle = hydrate(app, target, rendered, { episodeLogger: createEpisodeLogger() });

    const eps = handle.episodes();
    expect(eps.length).toBeGreaterThanOrEqual(2);
    expect(eps[0]?.trigger.kind).toBe("ssr.hydrate");
    expect(eps[0]?.id).toBe(rendered.bootstrapEpisode.id);
    expect(eps[1]?.trigger).toMatchObject({ kind: "lifecycle", target: "app.start" });
    handle.dispose();
  });

  it("does not re-fire app.init effects during hydration", async () => {
    const provider = userProvider();
    const app = makeApp();
    const rendered = await serverRendered(app, provider);
    expect(provider).toHaveBeenCalledTimes(1);

    const handle = hydrate(app, target, rendered, { providers: { "http.get": provider } });

    expect(provider).toHaveBeenCalledTimes(1);
    handle.dispose();
  });

  it("overlays snapshot.slots onto app.live but keeps volatile slots at default", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    expect(rendered.snapshot.slots).not.toHaveProperty("draft");

    const handle = hydrate(app, target, rendered);

    expect(app.live?.user).toEqual({ id: "u_1", name: "Yui" });
    expect(app.live?.draft).toBe("");
    handle.dispose();
  });

  it("keeps episode continuity across hydration → user click → ui.click episode", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    const handle = hydrate(app, target, rendered, { episodeLogger: createEpisodeLogger() });

    (app as MountedApp)._dispatch("inc", {});

    const order = handle.episodes().map((e) => e.trigger.kind);
    expect(order[0]).toBe("ssr.hydrate");
    expect(order.indexOf("ui.click")).toBeGreaterThan(order.indexOf("ssr.hydrate"));
    expect(app.live?.count).toBe(1);
    handle.dispose();
  });

  it("persists the bootstrap episode through the localStorage mirror", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    const { impl: lsImpl, backing } = memoryStorage();
    const logger = createEpisodeLogger({
      localStorage: true,
      localStorageKey: "k.eps",
      localStorageImpl: lsImpl,
    });
    const handle = hydrate(app, target, rendered, { episodeLogger: logger });

    const parsed = JSON.parse(backing.get("k.eps") ?? "[]") as Array<{
      trigger: { kind: string };
      id: string;
    }>;
    expect(parsed[0]?.trigger.kind).toBe("ssr.hydrate");
    expect(parsed[0]?.id).toBe(rendered.bootstrapEpisode.id);
    handle.dispose();
  });

  it("falls back to a cold CSR boot when snapshot.kumiki version mismatches", async () => {
    const provider = userProvider();
    const app = makeApp();
    const rendered = await serverRendered(app, provider);
    const mismatched = {
      ...rendered,
      snapshot: { ...rendered.snapshot, kumiki: 2 as unknown as 1 },
    };

    const handle = hydrate(app, target, mismatched, {
      episodeLogger: createEpisodeLogger(),
      providers: { "http.get": provider },
    });

    expect(handle.episodes()[0]?.trigger.kind).not.toBe("ssr.hydrate");
    // Once for the server pass, once more for the client's own init.
    expect(provider).toHaveBeenCalledTimes(2);
    handle.dispose();
  });

  it.each<[string, unknown]>([
    ["a newer version", 2],
    ["an older version", 0],
    ["no version", undefined],
  ])("boots cold over the served markup of a snapshot with %s, leaving the client's tree alone in the target", async (_, kumiki) => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    target.innerHTML = rendered.html;
    const served = target.firstElementChild;

    const handle = hydrate(app, target, versioned(rendered, kumiki));

    expect(target.children.length).toBe(1);
    expect(target.firstElementChild).not.toBe(served);
    expect(target.textContent).toContain("count: 0");
    handle.dispose();
  });

  it("shows the tiles a cold boot mounts in a target that no longer holds the served markup", async () => {
    const counted: number[] = [];
    const app = userApp([
      lifecycleReducer('tile.mount("Page")', (s) => {
        counted.push(target.children.length);
        return { slots: s, emits: [] };
      }),
    ]);
    const page = app.root;
    app.root = () => ({ kind: "box", children: page ? [page()] : [], props: { _tile: "Page" } });
    const rendered = await serverRendered(app);
    target.innerHTML = rendered.html;
    counted.length = 0;

    const handle = hydrate(app, target, versioned(rendered, 2));

    expect(counted).toEqual([1]);
    handle.dispose();
  });

  it("boots a further view of a running app over the served markup, leaving that view's tree alone in its target", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    const first = freshRoot();
    const running = mount(app, first);
    target.innerHTML = rendered.html;
    const served = target.firstElementChild;

    const view = hydrate(app, target, versioned(rendered, 2));

    expect(target.children.length).toBe(1);
    expect(target.firstElementChild).not.toBe(served);
    expect(target.textContent).toBe(first.textContent);
    view.dispose();
    running.dispose();
    first.remove();
  });

  it("leaves the served markup as it was when the cold boot throws before the app starts", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    target.innerHTML = rendered.html;
    const served = target.innerHTML;
    const NO_TOAST = new Error("no toast host");
    const builtins = [
      () => {
        throw NO_TOAST;
      },
    ];

    expect(() => hydrate(app, target, versioned(rendered, 2), { builtins })).toThrow(NO_TOAST);
    expect(target.innerHTML).toBe(served);
  });

  it.each<[string, MountOptions, boolean]>([
    ["replaces what the target holds when told it is served markup", { served: true }, false],
    ["keeps what the target holds otherwise, adding its tree after it", {}, true],
  ])("a mount %s", async (_, options, keeps) => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    target.innerHTML = rendered.html;
    const served = Array.from(target.children);

    const handle = mount(app, target, options);

    const tree = target.lastElementChild;
    expect(served).not.toContain(tree);
    expect(Array.from(target.children)).toEqual(keeps ? [...served, tree] : [tree]);
    handle.dispose();
  });

  it("throws when `hydrate: true` is passed without a bootstrap episode", () => {
    expect(() => mount(makeApp(), target, { hydrate: true })).toThrow(/bootstrapEpisode/);
  });

  it("replaces an SSR-prefilled DOM root instead of appending a second tree", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    target.innerHTML = rendered.html;
    expect(target.children.length).toBeGreaterThanOrEqual(1);

    const handle = hydrate(app, target, rendered);

    expect(target.children.length).toBe(1);
    handle.dispose();
  });
});
