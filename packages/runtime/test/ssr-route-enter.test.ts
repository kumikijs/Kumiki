import type {
  AppShape,
  CapabilityProvider,
  EffectSpec,
  EmitSpec,
  Episode,
  MountOptions,
  ParsedRoute,
  ReducerSpec,
  RenderToStringOptions,
} from "@kumikijs/runtime";
import { createEpisodeLogger, hydrate, mount, renderToString, routing } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";

/** An effect on `cap` that the host's provider of it answers. */
type Policy = NonNullable<EffectSpec["policy"]>;

const provided = (name: string, cap: string, more: Partial<EffectSpec> = {}): EffectSpec => ({
  name,
  cap,
  invoke: async (input, caps, signal, item) =>
    (await caps.provider(cap)?.(input, caps, signal, item)) ?? {
      kind: "err",
      value: "no provider",
    },
  ...more,
});

const at = (value: unknown): string => String((value as { path: string }).path);

const onEnter = (pattern: string, name: string, apply: ReducerSpec["apply"]): ReducerSpec => ({
  name,
  event: { kind: "lifecycle", name: `route.enter(${JSON.stringify(pattern)})` },
  apply,
});

const onResult = (effect: string, apply: ReducerSpec["apply"]): ReducerSpec => ({
  name: `${effect}ed`,
  event: { kind: "effect", effect, outcome: "ok" },
  apply,
});

const emitLoad = (input: string): EmitSpec => ({ effect: "load", args: [input] });

/** Adds `line` to the `log` slot, and emits `emits`. */
const noting =
  (line: string, emits: ReturnType<ReducerSpec["apply"]>["emits"] = []): ReducerSpec["apply"] =>
  (live) => ({ slots: { log: [...(live.log as string[]), line] }, emits });

type Parts = Pick<Partial<AppShape>, "init" | "slots" | "effects"> & { reducers: ReducerSpec[] };

/** An app of the pages `/a`, `/c` and `/b/x`, which is in `/b/*`, that shows what its reducers noted. */
function notingApp({ slots, effects, init = [], reducers }: Parts): AppShape {
  const app = bareApp({
    slots: { log: { value: [] }, ...slots },
    caps: ["http.get", "storage.read", "nav.push", "nav.replace"],
    effects: {
      load: provided("load", "http.get"),
      read: provided("read", "storage.read"),
      ...effects,
    },
    init,
    reducers,
  });
  const tile = () => ({ kind: "text" as const, text: (app.live?.log as string[]).join(", ") });
  app.routes = [
    { pattern: "/a", tile },
    { pattern: "/b/*", tile, subRoutes: [{ pattern: "/b/x", tile }] },
    { pattern: "/c", tile },
  ];
  return app;
}

/** Answers each request with the text it was asked for, in the order of `after`, in milliseconds. */
const echo =
  (after: Record<string, number> = {}): CapabilityProvider =>
  async (input) => {
    await new Promise((done) => setTimeout(done, after[String(input)] ?? 0));
    return { kind: "ok", value: input };
  };

const served = (app: AppShape, route: string, options: RenderToStringOptions = {}) =>
  renderToString(app, { route, routing, providers: { "http.get": echo() }, ...options });

/** `make()` on the page that `rendered` was sent to, as JSON, opened at `path`. */
function opened(
  make: () => AppShape,
  rendered: Awaited<ReturnType<typeof served>>,
  path: string,
  options: MountOptions = {},
) {
  const app = make();
  const root = freshRoot();
  const { snapshot, html } = JSON.parse(JSON.stringify(rendered)) as typeof rendered;
  root.innerHTML = html;
  const handle = hydrate(
    app,
    root,
    { snapshot, bootstrapEpisode: snapshot.bootstrap },
    { router: "memory", initialPath: path, providers: { "http.get": echo() }, ...options },
  );
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  return { app, handle, log: () => app.live?.log };
}

const shownIn = (html: string): string => html.replace(/^<style[^>]*>.*?<\/style>/s, "");

/** The `.ok` of `load` notes the text it was sent. */
const noteLoaded = onResult("load", (live, payload) => ({
  slots: { log: [...(live.log as string[]), `loaded ${payload.$1}`] },
  emits: [],
}));

describe("a server render enters the route it serves", () => {
  const loading = (): AppShape =>
    notingApp({
      reducers: [
        onEnter("/a", "enterA", (live, { $route }) => ({
          slots: { log: [...(live.log as string[]), `entered ${at($route)}`] },
          emits: [{ effect: "load", args: ["a"] }],
        })),
        noteLoaded,
      ],
    });

  it("waits for what its reducers load, and renders it", async () => {
    const { html, snapshot } = await served(loading(), "/a");

    expect(shownIn(html)).toContain("entered /a, loaded a");
    expect(snapshot.slots.log).toEqual(["entered /a", "loaded a"]);
  });

  it("runs none of them again in the page, nor asks again for what they loaded", async () => {
    const rendered = await served(loading(), "/a");
    const ask = vi.fn(echo());
    const { log } = opened(loading, rendered, "/a", { providers: { "http.get": ask } });
    await vi.waitFor(() => expect(log()).toEqual(["entered /a", "loaded a"]));
    await new Promise((done) => setTimeout(done, 5));

    expect(log()).toEqual(["entered /a", "loaded a"]);
    expect(ask).not.toHaveBeenCalled();
  });

  it("keeps an episode for each, after the bootstrap, and serves their values to the log alone", async () => {
    const whole: Episode[] = [];
    const rendered = await served(loading(), "/a", { onEpisode: (ep) => whole.push(ep) });

    const [bootstrap, entered, ...more] = whole;
    expect(more).toEqual([]);
    expect(bootstrap?.trigger).toMatchObject({ kind: "ssr.hydrate", target: "/a" });
    expect(entered?.trigger).toMatchObject({
      kind: "lifecycle",
      target: 'route.enter("/a")',
      payload: { $route: { path: "/a" } },
    });
    expect(entered?.steps.map(({ kind }) => kind)).toEqual([
      "reducer",
      "effect-start",
      "signal-update",
      "effect-end",
      "reducer",
      "signal-update",
    ]);
    expect(rendered.snapshot.entered).toMatchObject([{ id: entered?.id, withheld: true }]);

    const { handle } = opened(loading, rendered, "/a", { episodeLogger: createEpisodeLogger() });
    expect(handle.episodes().map(({ trigger }) => trigger.target)).toEqual([
      "/a",
      'route.enter("/a")',
    ]);
  });

  it("starts init's effects first, and waits for the loads of both at once", async () => {
    const app = notingApp({
      init: [{ effect: "load", args: ["init"] }],
      reducers: [
        onEnter("/a", "enterA", noting("entered", [{ effect: "load", args: ["a"] }])),
        noteLoaded,
      ],
    });
    const asked: string[] = [];
    const answer = echo({ init: 20, a: 5 });
    const whole: Episode[] = [];

    const { snapshot } = await served(app, "/a", {
      onEpisode: (ep) => whole.push(ep),
      providers: {
        "http.get": (input, caps, signal, item) => {
          asked.push(String(input));
          return answer(input, caps, signal, item);
        },
      },
    });

    expect(asked).toEqual(["init", "a"]);
    expect(snapshot.slots.log).toEqual(["entered", "loaded a", "loaded init"]);
    // Each result is in the episode that asked for it, whichever came first.
    const resultsIn = whole.map(({ steps }) =>
      steps.flatMap((step) => (step.kind === "effect-end" ? [step.value] : [])),
    );
    expect(resultsIn).toEqual([["init"], ["a"]]);
  });

  it("enters a nested route from the outermost in", async () => {
    const make = (): AppShape =>
      notingApp({
        reducers: [
          onEnter("/b/x", "enterX", noting("x")),
          onEnter("/b/*", "enterB", noting("b")),
          onEnter("/a", "enterA", noting("a")),
        ],
      });
    const rendered = await served(make(), "/b/x");
    expect(rendered.snapshot.slots.log).toEqual(["b", "x"]);

    expect(opened(make, rendered, "/b/x").log()).toEqual(["b", "x"]);
  });

  const keyOf = (input: unknown): string => String(input);

  it.each<[string, Policy, EmitSpec, string[]]>([
    ["once, for one value", { kind: "once" }, emitLoad("home"), ["home"]],
    ["once, for two values", { kind: "once" }, emitLoad("a"), ["home", "a"]],
    ["skip-while-running", { kind: "skip-while-running" }, emitLoad("a"), ["home"]],
    ["share, for one key", { kind: "share", keyOf, freshMs: 0 }, emitLoad("home"), ["home"]],
    ["share, for two keys", { kind: "share", keyOf, freshMs: 0 }, emitLoad("a"), ["home", "a"]],
    [
      "share, with a refetch",
      { kind: "share", keyOf, freshMs: 0 },
      { ...emitLoad("home"), refetch: true },
      ["home"],
    ],
    ["latest", { kind: "latest" }, emitLoad("a"), ["a"]],
  ])("follows the policy of an effect that both emit: %s", async (_what, policy, emit, loaded) => {
    const app = notingApp({
      effects: { load: provided("load", "http.get", { policy }) },
      init: [emitLoad("home")],
      reducers: [onEnter("/a", "enterA", noting("entered", [emit])), noteLoaded],
    });

    const { snapshot } = await served(app, "/a");

    expect(snapshot.slots.log).toEqual(["entered", ...loaded.map((what) => `loaded ${what}`)]);
    const steps = [snapshot.bootstrap, ...snapshot.entered].flatMap((ep) => ep.steps);
    const ended = steps.filter(({ kind }) => /^effect-(end|cancel|skip)$/.test(kind));
    expect(ended).toHaveLength(2);
  });

  it("loads again on the server once a shared `ok` is not fresh", async () => {
    const chain = (freshMs: number): AppShape =>
      notingApp({
        effects: {
          load: provided("load", "http.get", { policy: { kind: "share", keyOf, freshMs } }),
          next: provided("next", "http.get"),
        },
        reducers: [
          onEnter("/a", "enterA", noting("entered", [emitLoad("home")])),
          onResult("load", noting("loaded", [{ effect: "next", args: ["later"] }])),
          onResult("next", (live, payload) => {
            const again = (live.log as string[]).includes("next") ? [] : [emitLoad("home")];
            return noting("next", again)(live, payload);
          }),
        ],
      });

    expect((await served(chain(60_000), "/a")).snapshot.slots.log).toEqual([
      "entered",
      "loaded",
      "next",
    ]);
    expect((await served(chain(0), "/a")).snapshot.slots.log).toEqual([
      "entered",
      "loaded",
      "next",
      "loaded",
      "next",
    ]);
  });

  it("records a reducer that panics, and goes on with the others", async () => {
    captureConsole("error");
    const make = (): AppShape =>
      notingApp({
        reducers: [
          onEnter("/a", "broken", () => {
            throw new Error("no such post");
          }),
          onEnter("/a", "enterA", noting("entered")),
        ],
      });
    const rendered = await served(make(), "/a");

    expect(rendered.snapshot.entered.map(({ status }) => status)).toEqual(["panic", "completed"]);
    expect(rendered.snapshot.slots.log).toEqual(["entered"]);
    expect(opened(make, rendered, "/a").log()).toEqual(["entered"]);
  });
});

describe("what a server render leaves of a route's entry to the page", () => {
  it("is an effect that only the page answers, which runs there once", async () => {
    const make = (): AppShape =>
      notingApp({
        reducers: [
          onEnter("/a", "enterA", noting("entered", [{ effect: "read", args: ["draft"] }])),
          onResult("read", noting("read")),
          {
            ...onEnter("", "start", noting("started")),
            event: { kind: "lifecycle", name: "app.start" },
          },
        ],
      });
    const rendered = await served(make(), "/a");
    expect(rendered.snapshot.slots.log).toEqual(["entered"]);
    expect(rendered.snapshot.entered).toMatchObject([
      { deferred: [{ effect: "read", args: ["draft"] }] },
    ]);

    const read = vi.fn(echo());
    const { log } = opened(make, rendered, "/a", { providers: { "storage.read": read } });
    await vi.waitFor(() => expect(log()).toEqual(["entered", "started", "read"]));
    expect(read.mock.calls.map(([input]) => input)).toEqual(["draft"]);
  });

  it("is an effect that answers with a stream, which has no end to wait for", async () => {
    const make = (): AppShape => {
      const app = notingApp({
        reducers: [
          onEnter("/a", "enterA", noting("entered", [{ effect: "load", args: ["feed"] }])),
        ],
      });
      const { load } = app.effects;
      if (load) app.effects.load = { ...load, stream: true };
      return app;
    };
    const onServer = vi.fn(echo());
    const providers = { "http.get": onServer };
    const rendered = await served(make(), "/a", { providers });
    expect(onServer).not.toHaveBeenCalled();
    expect(rendered.snapshot.entered).toMatchObject([
      { deferred: [{ effect: "load", args: ["feed"] }] },
    ]);

    const inPage = vi.fn(echo());
    opened(make, rendered, "/a", { providers: { "http.get": inPage } });
    await vi.waitFor(() => expect(inPage).toHaveBeenCalledTimes(1));
  });

  it("is a reducer that gives a volatile slot a value, and those after it", async () => {
    const make = (): AppShape =>
      notingApp({
        slots: { draft: { value: "", volatile: true } },
        reducers: [
          onEnter("/a", "first", noting("first")),
          onEnter("/a", "reset", (live) => ({
            ...noting("reset")(live, {}),
            slots: { draft: "", log: [...(live.log as string[]), "reset"] },
          })),
          onEnter("/a", "fill", (live) => ({
            slots: { draft: "typed", log: [...(live.log as string[]), "filled"] },
            emits: [],
          })),
          onEnter("/a", "last", noting("last")),
        ],
      });
    const rendered = await served(make(), "/a");
    expect(rendered.snapshot.slots.log).toEqual(["first", "reset"]);

    const { app, log } = opened(make, rendered, "/a");
    expect(log()).toEqual(["first", "reset", "filled", "last"]);
    expect(app.live?.draft).toBe("typed");
  });

  const filling = (outcome: "ok" | "err", more: Partial<ReducerSpec> = {}): (() => AppShape) => {
    const entering = onEnter("/a", "enterA", noting("entered", [emitLoad("a"), emitLoad("b")]));
    return () =>
      notingApp({
        slots: { kept: { value: "", volatile: true } },
        reducers: [
          entering,
          {
            name: "keep",
            event: { kind: "effect", effect: "load", outcome },
            apply: (live, { $1, $2 }) => ({
              slots: {
                log: [...(live.log as string[]), `${outcome} ${$2}`],
                ...($2 === "a" ? { kept: $1 } : {}),
              },
              emits: [],
            }),
            ...more,
          },
        ],
      });
  };

  it("is a request whose answer goes into a volatile slot, which is not sent twice", async () => {
    const make = filling("ok", { takesVolatile: true });
    const onServer = vi.fn(echo());
    const rendered = await served(make(), "/a", { providers: { "http.get": onServer } });
    expect(onServer).not.toHaveBeenCalled();
    expect(rendered.snapshot.slots.log).toEqual(["entered"]);

    const { app, log } = opened(make, rendered, "/a");
    await vi.waitFor(() => expect(log()).toEqual(["entered", "ok a", "ok b"]));
    expect(app.live?.kept).toBe("a");
  });

  it("is one whose failure turns out to go into one, and no other", async () => {
    const make = filling("err");
    const failing: CapabilityProvider = async (input) => ({ kind: "err", value: `no ${input}` });
    const providers = { "http.get": failing };
    const rendered = await served(make(), "/a", { providers });
    expect(rendered.snapshot.slots.log).toEqual(["entered", "err b"]);
    expect(rendered.snapshot.entered).toMatchObject([
      { deferred: [{ effect: "load", args: ["a"] }] },
    ]);

    const { app, log } = opened(make, rendered, "/a", { providers });
    await vi.waitFor(() => expect(log()).toEqual(["entered", "err b", "err a"]));
    expect(app.live?.kept).toBe("no a");
  });

  it("is an effect on a capability of the host, whatever its name begins with", async () => {
    const make = (): AppShape => {
      const app = notingApp({
        effects: { probe: provided("probe", "http.head") },
        reducers: [
          onEnter("/a", "enterA", noting("entered", [{ effect: "probe", args: [{ url: "/x" }] }])),
          onResult("probe", noting("probed")),
        ],
      });
      app.caps.push("http.head");
      return app;
    };
    const rendered = await served(make(), "/a", { origin: "https://kumiki.example" });
    expect(rendered.snapshot.slots.log).toEqual(["entered"]);

    const { log } = opened(make, rendered, "/a", { providers: { "http.head": echo() } });
    await vi.waitFor(() => expect(log()).toEqual(["entered", "probed"]));
  });

  it("is a move to another route, with which the entry ends", async () => {
    const make = (): AppShape =>
      notingApp({
        reducers: [
          onEnter("/a", "guard", noting("guard", [{ effect: "navigate", args: [{ path: "/c" }] }])),
          onEnter("/a", "enterA", noting("entered")),
          onEnter("/c", "enterC", noting("c")),
        ],
      });
    const rendered = await served(make(), "/a");
    expect(rendered.snapshot.slots.log).toEqual(["guard"]);

    const { app, log } = opened(make, rendered, "/a");
    expect(app.live?.route).toMatchObject({ path: "/c" });
    expect(log()).toEqual(["guard", "c"]);
  });

  it("is the whole entry where init moves to another route", async () => {
    const make = (): AppShape =>
      notingApp({
        init: [{ effect: "navigate", args: [{ path: "/c" }] }],
        reducers: [onEnter("/a", "enterA", noting("a")), onEnter("/c", "enterC", noting("c"))],
      });
    const rendered = await served(make(), "/a");
    expect(rendered.snapshot).toMatchObject({ slots: { log: [] }, entered: [] });

    expect(opened(make, rendered, "/a").log()).toEqual(["c"]);
  });
});

describe("a page that enters its route itself", () => {
  const make = (): AppShape =>
    notingApp({
      reducers: [
        onEnter("/a", "enterA", (live, { $route }) => ({
          slots: { log: [...(live.log as string[]), routing.href($route as ParsedRoute)] },
          emits: [],
        })),
      ],
    });

  it("is one at another URL than the server was asked for", async () => {
    const rendered = await served(make(), "/a");
    expect(opened(make, rendered, "/a#top").log()).toEqual(["/a", "/a#top"]);
    expect(opened(make, rendered, "/a?page=2").log()).toEqual(["/a", "/a?page=2"]);
  });

  it.each([
    ["/a?q=hello%20world", "/a?q=hello+world"],
    ["/a?next=/home", "/a?next=%2Fhome"],
    ["/a?tags=a,b", "/a?tags=a%2Cb"],
    ["/a?flag", "/a?flag="],
    ["/a?tag=b&q=x&tag=a", "/a?tag=b&tag=a&q=x"],
  ])("is none at the one it was asked for, however its query is written: %s", async (url, href) => {
    const rendered = await served(make(), url);
    expect(rendered.snapshot.slots.log).toEqual([href]);
    expect(opened(make, rendered, url).log()).toEqual([href]);
  });

  it("is one whose mount is not told what the server entered", async () => {
    const { snapshot, html } = await served(make(), "/a");
    const app = make();
    const root = freshRoot();
    root.innerHTML = html;
    const handle = mount(app, root, {
      router: "memory",
      initialPath: "/a",
      hydrate: true,
      ssrSnapshot: snapshot.slots,
      bootstrapEpisode: snapshot.bootstrap,
    });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    expect(app.live?.log).toEqual(["/a", "/a"]);
  });
});

describe("the origin of a server render", () => {
  it.each([
    "example.com",
    "/here",
    "file:///srv",
    "",
  ])("is refused when it is %j", async (origin) => {
    await expect(renderToString(notingApp({ reducers: [] }), { origin })).rejects.toThrow(
      /origin is ".*", not an address such as "https:\/\/example\.com"/,
    );
  });
});
