import type { AppShape, CapabilityProvider, MountedApp, MountOptions } from "@kumikijs/runtime";
import { createEpisodeLogger, hydrate, mount, renderToString, routing } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import * as _stdlibCore from "../src/stdlib.ts";
import { bareApp, lifecycleReducer, userTile } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { memoryStorage } from "./helpers/episode-apps.ts";
import { userApp, userProvider } from "./helpers/ssr-user-app.ts";
import { thrownBy } from "./helpers/thrown.ts";

function makeApp(): AppShape {
  return userApp([
    {
      name: "started",
      event: { kind: "lifecycle", name: "app.start" },
      apply: () => ({ slots: {}, emits: [] }),
    },
  ]);
}

/**
 * `slots` with an entry `name` holding `value` added, read back from JSON text as a page reads
 * its snapshot, so that an entry named `__proto__` is an own key like any other.
 */
function withEntry(slots: Record<string, unknown>, name: string, value: unknown) {
  const added = JSON.stringify({ [name]: value }).slice(1, -1);
  return JSON.parse(`{${added},${JSON.stringify(slots).slice(1)}`) as Record<string, unknown>;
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

/** Starts `app` in `target`, which holds the markup `rendered` was served with. */
type Start = (app: AppShape, target: HTMLElement, rendered: Rendered) => ReturnType<typeof mount>;

/** Breaks `app` after its server pass, so only the client's start meets the throw. */
type Break = (app: AppShape) => void;

const starts: [string, Start][] = [
  ["hydrate with a snapshot of this version", (app, target, r) => hydrate(app, target, r)],
  [
    "hydrate with a snapshot of another version",
    (app, target, r) => hydrate(app, target, versioned(r, 2)),
  ],
  [
    "a mount told the target is served markup",
    (app, target) => mount(app, target, { served: true }),
  ],
];

const breaks: [string, Break][] = [
  [
    "its root throws",
    (app) => {
      app.root = () => {
        throw new Error("no page");
      };
    },
  ],
  [
    "a slot's initial value throws",
    (app) => {
      app.slots.broken = _stdlibCore.slotInitial("broken", () => _stdlibCore.index([1, 2], 5));
    },
  ],
];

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

  it("opens the episodes of what a deferred effect runs as it is dispatched before app.start's", async () => {
    const app = bareApp({
      caps: ["nav.push"],
      init: [
        { effect: "log", args: [{ level: "info", message: "boot", data: {} }] },
        { effect: "navigate", args: [{ path: "/b" }] },
      ],
      reducers: [
        "app.error",
        "app.start",
        'route.enter("/a")',
        'route.leave("/a")',
        'route.enter("/b")',
      ].map((name) => lifecycleReducer(name, () => ({ slots: {}, emits: [] }))),
    });
    app.routes = ["/a", "/b"].map((pattern) => ({ pattern, tile: () => userTile("Page") }));
    const errors = captureConsole("error");
    const rendered = await renderToString(app, { route: "/a", routing });
    delete app.live;
    const root = freshRoot();
    onTestFinished(() => root.remove());
    const logger = createEpisodeLogger();
    const handle = hydrate(app, root, rendered, {
      router: "memory",
      initialPath: "/a",
      episodeLogger: logger,
    });
    onTestFinished(() => handle.dispose());

    expect(logger.list().map((ep) => ep.trigger)).toMatchObject([
      { kind: "ssr.hydrate", target: "/a" },
      {
        target: "app.error",
        payload: {
          $event: {
            category: "capability",
            location: 'effect "log"',
            "episode-id": { _tag: "None" },
          },
        },
      },
      { target: 'route.leave("/a")' },
      { target: 'route.enter("/b")' },
      { target: "app.start" },
    ]);
    expect(errors).toEqual([
      '[kumiki] panic in effect "log": capability "log.write" is not declared in app.caps',
    ]);
  });

  it("runs the standard effects the bootstrap deferred before app.start, and skips any other name with a warning", async () => {
    const ran: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      ran.push(String((args[1] as { message: string }).message));
    });
    const warnings = captureConsole("warn");
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const app = userApp([
      {
        name: "started",
        event: { kind: "lifecycle", name: "app.start" },
        apply: () => ({
          slots: {},
          emits: [{ effect: "log", args: [{ level: "info", message: "started", data: {} }] }],
        }),
      },
    ]);
    app.caps = [...app.caps, "log.write"];
    const provider = userProvider();
    const rendered = await serverRendered(app, provider);
    const boot = { effect: "log", args: [{ level: "info", message: "boot", data: {} }] };
    const bootstrap = {
      ...rendered.bootstrapEpisode,
      deferred: [boot, { effect: "loadUser", args: [{ url: "/api/me" }] }],
    };

    const { dispose } = hydrate(
      app,
      target,
      { ...rendered, bootstrapEpisode: bootstrap },
      { providers: { "http.get": provider } },
    );
    onTestFinished(dispose);

    await vi.waitFor(() => expect(ran).toEqual(["boot", "started"]));
    expect(provider).toHaveBeenCalledTimes(1);
    expect(warnings).toEqual([
      'kumiki: the server left "loadUser" for this page to run, and this runtime has no standard effect of that name, so it was skipped.',
    ]);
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

  it("keeps a volatile slot at its default when the snapshot holds an entry for it, as a server's that declares the slot otherwise does", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    const slots = { ...rendered.snapshot.slots, draft: "served" };

    const handle = hydrate(app, target, { ...rendered, snapshot: { ...rendered.snapshot, slots } });

    expect(app.live?.draft).toBe("");
    expect(app.live?.user).toEqual({ id: "u_1", name: "Yui" });
    handle.dispose();
  });

  it.each([
    { name: "toString", value: 5 },
    { name: "constructor", value: 9 },
    { name: "hasOwnProperty", value: "x" },
    { name: "__proto__", value: { injected: 1 } },
    { name: "gone", value: 1 },
  ])("skips a snapshot entry named $name, which the app declares no slot for", async ({
    name,
    value,
  }) => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    const slots = withEntry(rendered.snapshot.slots, name, value);
    expect(Object.hasOwn(slots, name)).toBe(true);

    const handle = hydrate(app, target, { ...rendered, snapshot: { ...rendered.snapshot, slots } });

    expect(Object.keys(app.live ?? {}).sort()).toEqual(["count", "draft", "route", "user"]);
    expect(Object.getPrototypeOf(app.live)).toBe(Object.prototype);
    expect(app.live?.user).toEqual({ id: "u_1", name: "Yui" });
    handle.dispose();
  });

  it("gives a slot the app declares as `__proto__` its snapshot entry, as an own entry", () => {
    const app = makeApp();
    Object.defineProperty(app.slots, "__proto__", { value: { value: 0 }, enumerable: true });

    const handle = mount(app, target, {
      providers: { "http.get": userProvider() },
      ssrSnapshot: JSON.parse('{"count": 3, "__proto__": 7}') as Record<string, unknown>,
    });

    expect(Object.getOwnPropertyDescriptor(app.live, "__proto__")?.value).toBe(7);
    expect(Object.getPrototypeOf(app.live)).toBe(Object.prototype);
    expect(app.live?.count).toBe(3);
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

  it.each<[string, unknown]>([
    ["a newer version", 2],
    ["an older version", 0],
    ["no version", undefined],
  ])("boots cold over the served markup of a snapshot with %s, leaving the client's tree alone in the target", async (_, kumiki) => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    target.innerHTML = rendered.html;
    const served = target.firstElementChild;
    const pending = vi.fn<CapabilityProvider>(() => new Promise(() => {}));

    const handle = hydrate(app, target, versioned(rendered, kumiki), {
      episodeLogger: createEpisodeLogger(),
      providers: { "http.get": pending },
    });
    onTestFinished(() => handle.dispose());

    expect(target.children.length).toBe(1);
    expect(target.firstElementChild).not.toBe(served);
    expect(target.textContent).toContain("Hi guest");
    expect(pending).toHaveBeenCalledTimes(1);
    expect(handle.episodes()[0]?.trigger.kind).not.toBe("ssr.hydrate");
  });

  it("shows the tiles a cold boot mounts in a target that no longer holds the served markup", async () => {
    const counted: number[] = [];
    const app = bareApp({
      root: () => userTile("Page"),
      reducers: [
        lifecycleReducer('tile.mount("Page")', (s) => {
          counted.push(target.children.length);
          return { slots: s, emits: [] };
        }),
      ],
    });
    const rendered = await serverRendered(app);
    target.innerHTML = rendered.html;

    const handle = hydrate(app, target, versioned(rendered, 2));
    onTestFinished(() => handle.dispose());

    expect(counted).toEqual([1]);
  });

  it("boots a further view of a running app over the served markup, leaving that view's tree alone in its target", async () => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    const first = freshRoot();
    onTestFinished(() => first.remove());
    const running = mount(app, first);
    onTestFinished(() => running.dispose());
    target.innerHTML = rendered.html;
    const served = target.firstElementChild;

    const view = hydrate(app, target, versioned(rendered, 2));
    onTestFinished(() => view.dispose());

    expect(target.children.length).toBe(1);
    expect(target.firstElementChild).not.toBe(served);
    expect(target.textContent).toBe(first.textContent);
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

    expect(thrownBy(() => hydrate(app, target, versioned(rendered, 2), { builtins }))).toBe(
      NO_TOAST,
    );
    expect(target.innerHTML).toBe(served);
  });

  it.each<[string, MountOptions, boolean, boolean]>([
    [
      "replaces what the target holds when told it is served markup",
      { served: true },
      false,
      false,
    ],
    ["keeps what the target holds otherwise, adding its tree after it", {}, false, true],
    [
      "of a further view replaces what its target holds when told it is served markup",
      { served: true },
      true,
      false,
    ],
    [
      "of a further view keeps what its target holds otherwise, adding its tree after it",
      {},
      true,
      true,
    ],
  ])("a mount %s", async (_, options, further, keeps) => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    if (further) {
      const first = freshRoot();
      onTestFinished(() => first.remove());
      const running = mount(app, first);
      onTestFinished(() => running.dispose());
    }
    target.innerHTML = `\n  ${rendered.html}\n`;
    const served = Array.from(target.childNodes);

    const handle = mount(app, target, options);
    onTestFinished(() => handle.dispose());

    const tree = target.lastChild;
    expect(served).not.toContain(tree);
    expect(Array.from(target.childNodes)).toEqual(keeps ? [...served, tree] : [tree]);
  });

  it.each(
    starts.flatMap(([how, start]) =>
      breaks.map(([what, broken]): [string, string, Start, Break] => [how, what, start, broken]),
    ),
  )("%s leaves only the panic display in a target of served markup when %s", async (_, __, start, broken) => {
    const app = makeApp();
    const rendered = await serverRendered(app);
    broken(app);
    target.innerHTML = `\n  ${rendered.html}\n`;

    const handle = start(app, target, rendered);
    onTestFinished(() => handle.dispose());

    expect(Array.from(target.childNodes)).toEqual([target.querySelector("[data-kumiki-panic]")]);
  });

  it("throws when `hydrate: true` is passed without a bootstrap episode", () => {
    expect(() => mount(makeApp(), target, { hydrate: true })).toThrow(/bootstrapEpisode/);
  });

  const REFUSED = new Error("refused");
  const refuse = () => {
    throw REFUSED;
  };
  it.each<[string, string, Partial<MountOptions>, boolean]>([
    ["installing the builtins", "leaves the served markup", { builtins: [refuse] }, true],
    [
      "taking in the bootstrap episode",
      "empties the target",
      { episodeLogger: createEpisodeLogger({ onCommit: refuse }) },
      false,
    ],
  ])("a throw %s %s, with no app.start fired", async (_, __, options, kept) => {
    const started: string[] = [];
    const app = userApp([
      lifecycleReducer("app.start", (s) => {
        started.push("app.start");
        return { slots: s, emits: [] };
      }),
    ]);
    const rendered = await serverRendered(app);
    target.innerHTML = rendered.html;
    const served = target.innerHTML;

    expect(thrownBy(() => hydrate(app, target, rendered, options))).toBe(REFUSED);
    expect(target.innerHTML).toBe(kept ? served : "");
    expect(started).toEqual([]);
  });

  it("leaves the focus on the unbound control the visitor is in", async () => {
    const app = bareApp({
      root: () => ({ kind: "column", children: [{ kind: "input" }, { kind: "input" }] }),
    });
    const rendered = await serverRendered(app);
    const root = freshRoot();
    root.innerHTML = rendered.html;
    root.querySelectorAll("input")[1]?.focus();
    const handle = hydrate(app, root, rendered);
    onTestFinished(() => handle.dispose());
    expect(document.activeElement).toBe(root.querySelectorAll("input")[1]);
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
