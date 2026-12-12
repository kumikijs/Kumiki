import type { AppShape, MountedApp, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountRouted } from "./helpers/routing.ts";
import { tick } from "./helpers/time.ts";

let root: HTMLElement;
beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

type Effect = "navigate" | "navigate-replace";
type RouterMode = "history" | "memory";
type Input = {
  path: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  external?: boolean;
};

const page =
  (text: string): (() => TileNode) =>
  () => ({ kind: "text", text, props: {} });

/**
 * Two pages, `/a` and `/b`. A click on `go` emits `effect` with `input`, the effect's err
 * `message`s are kept in `refused`, and leaving `/a` records that it ran.
 */
function navApp(
  effect: Effect,
  input: Input,
): { app: AppShape; left: string[]; refused: string[] } {
  const left: string[] = [];
  const refused: string[] = [];
  const reducers: ReducerSpec[] = [
    {
      name: "go",
      event: { kind: "ui", ev: "click" },
      apply: (s) => ({ slots: s, emits: [{ effect, args: [input] }] }),
    },
    {
      name: "refusedGo",
      event: { kind: "effect", effect, outcome: "err" },
      apply: (s, payload) => {
        refused.push((payload.$1 as { message: string }).message);
        return { slots: s, emits: [] };
      },
    },
    {
      name: "leaveA",
      event: { kind: "lifecycle", name: 'route.leave("/a")' },
      apply: (s) => {
        left.push("/a");
        return { slots: s, emits: [] };
      },
    },
  ];
  const app = bareApp({
    caps: ["nav.push", "nav.replace"],
    root: () => ({ kind: "text", text: "", props: {} }),
    reducers,
    routes: [
      { pattern: "/a", tile: page("page a") },
      { pattern: "/b", tile: page("page b") },
      { pattern: "/404", tile: page("not found") },
    ],
  });
  return { app, left, refused };
}

/**
 * The document's own navigations, mocked so the document stays where it is, and the history
 * router's writes, spied through so they still move history.
 */
function watchNavigations() {
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
  const replace = vi.spyOn(window.location, "replace").mockImplementation(() => undefined);
  const pushState = vi.spyOn(window.history, "pushState");
  const replaceState = vi.spyOn(window.history, "replaceState");
  return { assign, replace, pushState, replaceState };
}

function mountAt(app: AppShape, router: RouterMode): MountedApp {
  if (router === "history") {
    window.history.replaceState(null, "", "/a");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
  }
  return mountRouted(app, root, { router });
}

/** What a click on `go` did, mounted at `/a` under `router`. */
async function follow(effect: Effect, router: RouterMode, input: Input) {
  const errors = captureConsole("error");
  const { app, left, refused } = navApp(effect, input);
  const m = mountAt(app, router);
  const seen = watchNavigations();
  m._dispatch("go", {});
  await tick(0);
  return {
    assigned: seen.assign.mock.calls.map((c) => c[0]),
    replaced: seen.replace.mock.calls.map((c) => c[0]),
    written: [...seen.pushState.mock.calls, ...seen.replaceState.mock.calls].map((c) => c[2]),
    shown: root.textContent,
    path: (app.live?.route as { path: string }).path,
    left,
    refused,
    errors,
  };
}

/** Where the app was before the click, and nothing else moved. */
const STAYED = {
  assigned: [],
  replaced: [],
  written: [],
  shown: "page a",
  path: "/a",
  left: [],
  errors: [],
};

/** Read the page as at `href`, on `origin`, with `baseURI` as its document's base URL. */
function pageAt(href: string, origin: string, baseURI: string): void {
  vi.spyOn(location, "href", "get").mockReturnValue(href);
  vi.spyOn(location, "origin", "get").mockReturnValue(origin);
  vi.spyOn(location, "protocol", "get").mockReturnValue(new URL(href).protocol);
  vi.spyOn(document, "baseURI", "get").mockReturnValue(baseURI);
}

const outside = (where: string): string =>
  `Error: "${where}" is outside this app; add external: true to follow it`;

const ROWS: { effect: Effect; router: RouterMode; document: "assigned" | "replaced" }[] = [
  { effect: "navigate", router: "history", document: "assigned" },
  { effect: "navigate", router: "memory", document: "assigned" },
  { effect: "navigate-replace", router: "history", document: "replaced" },
  { effect: "navigate-replace", router: "memory", document: "replaced" },
];

/** Targets on another origin of `http://localhost:3000/a`, and the origin, or scheme, each names. */
const AWAY: [string, string][] = [
  ["https://example.com/away", "https://example.com"],
  ["//example.com/away", "http://example.com"],
  ["/\\example.com/away", "http://example.com"],
  ["\\\\example.com/away", "http://example.com"],
  ["HTTPS://EXAMPLE.COM/x", "https://example.com"],
  ["mailto:someone@example.com", "mailto:"],
];

const notFollowed = (scheme: string): string =>
  `Error: "${scheme}" is a scheme this runtime does not navigate to`;
const notAUrl = (target: string): string =>
  `Error: ${JSON.stringify(target)} names an origin but is not a URL`;

/** Targets no link is followed to either, and the refusal each is. */
const REFUSED: [string, string][] = [
  ["javascript:alert(1)", notFollowed("javascript:")],
  ["JavaScript:alert(1)", notFollowed("javascript:")],
  ["data:text/html,<p>hi</p>", notFollowed("data:")],
  [`blob:${location.origin}/x`, notFollowed("blob:")],
  ["https://exa mple.com/x", notAUrl("https://exa mple.com/x")],
  ["http://[", notAUrl("http://[")],
  ["//[", notAUrl("//[")],
];

describe("runtime: a navigate or navigate-replace to another origin", () => {
  describe.each(ROWS)("$effect under the $router router", ({ effect, router, document }) => {
    it.each(
      AWAY,
    )("with external: true, sends the document to %s, as a link to it would, and leaves the app where it was", async (target) => {
      expect(await follow(effect, router, { path: target, external: true })).toEqual({
        ...STAYED,
        [document]: [target],
        refused: [],
      });
    });

    it.each(
      AWAY,
    )("without external, refuses %s as the effect's err, naming %s", async (target, where) => {
      expect(await follow(effect, router, { path: target })).toEqual({
        ...STAYED,
        refused: [outside(where)],
      });
    });

    it.each(
      REFUSED.flatMap(([target, refusal]) =>
        [false, true].map((external) => ({ target, refusal, external })),
      ),
    )("refuses $target with external: $external, as no link is followed to it", async ({
      target,
      refusal,
      external,
    }) => {
      expect(await follow(effect, router, { path: target, external })).toEqual({
        ...STAYED,
        refused: [refusal],
      });
    });

    it("puts params and query into a target on another origin", async () => {
      const input = {
        path: "https://example.com/u/:id",
        params: { id: "a b" },
        query: { q: "1" },
        external: true,
      };
      expect(await follow(effect, router, input)).toEqual({
        ...STAYED,
        [document]: ["https://example.com/u/a%20b?q=1"],
        refused: [],
      });
    });
  });

  it.each([
    { router: "history", external: false, written: ["/.//evil.com"] },
    { router: "history", external: true, written: ["/.//evil.com"] },
    { router: "memory", external: false, written: [] },
    { router: "memory", external: true, written: [] },
  ] as const)("keeps a template written as a path one under the $router router, external: $external, when an empty param leaves `//` in front", async ({
    router,
    external,
    written,
  }) => {
    const input = { path: "/{team}/{user}", params: { team: "", user: "evil.com" }, external };
    expect(await follow("navigate", router, input)).toEqual({
      ...STAYED,
      written,
      shown: "not found",
      path: "//evil.com",
      left: ["/a"],
      refused: [],
    });
  });

  it.each([
    { router: "history", written: ["/https:example.com"] },
    { router: "memory", written: [] },
  ] as const)("keeps a template written as a path one under the $router router when its params spell a scheme", async ({
    router,
    written,
  }) => {
    const input = {
      path: "{scheme}:{rest}",
      params: { scheme: "https", rest: "example.com" },
      external: true,
    };
    expect(await follow("navigate", router, input)).toEqual({
      ...STAYED,
      written,
      shown: "not found",
      path: "/https:example.com",
      left: ["/a"],
      refused: [],
    });
  });

  describe("cuts what an err shows of a long target short", () => {
    it("names only the scheme of a megabyte-long data: URL", async () => {
      const path = `data:text/plain,${"x".repeat(1_000_000)}`;
      const r = await follow("navigate", "memory", { path, external: true });
      expect(r.refused).toEqual([notFollowed("data:")]);
    });

    it("shows 200 characters of a target that is no URL", async () => {
      const path = `https://exa mple.com/${"x".repeat(10_000)}`;
      const r = await follow("navigate", "memory", { path, external: true });
      const shown = `${JSON.stringify(path).slice(0, 200)}…`;
      expect(r.refused).toEqual([`Error: ${shown} names an origin but is not a URL`]);
    });
  });

  describe("on an https: page", () => {
    it.each([
      [true, { assigned: ["http:b"], refused: [] }],
      [false, { refused: [outside("http://b")] }],
    ] as const)("reads http:b as the host b, with external: %s", async (external, moved) => {
      pageAt("https://app.example/a", "https://app.example", "https://app.example/a");
      expect(await follow("navigate", "memory", { path: "http:b", external })).toEqual({
        ...STAYED,
        ...moved,
      });
    });
  });

  describe("in a sandboxed frame, whose about:srcdoc reads its parent's base URL and has an opaque origin", () => {
    beforeEach(() => {
      pageAt("about:srcdoc", "null", "https://playground.example/run");
    });

    it.each([
      [{ path: "//example.com/away", external: true }, { assigned: ["//example.com/away"] }],
      [{ path: "//example.com/away" }, { refused: [outside("https://example.com")] }],
      [{ path: "about:blank", external: true }, { refused: [notFollowed("about:")] }],
      [
        { path: "/b", external: true },
        { shown: "page b", path: "/b", left: ["/a"] },
      ],
    ])("handles %j", async (input, moved) => {
      expect(await follow("navigate", "memory", input)).toEqual({
        ...STAYED,
        refused: [],
        ...moved,
      });
    });
  });

  it("refuses a data: URL on a page at a data: URL, whose origin is opaque", async () => {
    pageAt("data:text/html,app", "null", "data:text/html,app");
    const input = { path: "data:text/html,x", external: true };
    expect(await follow("navigate", "memory", input)).toEqual({
      ...STAYED,
      refused: [notFollowed("data:")],
    });
  });

  describe.each([
    ["navigate", "pushState"],
    ["navigate-replace", "replaceState"],
  ] as const)("%s still takes a target on the page's own origin through the history router", (effect) => {
    it.each([
      { path: "/b", external: true },
      { path: "http://localhost:3000/b" },
      { path: "http://localhost:3000/b", external: true },
    ])("%j", async (input) => {
      expect(await follow(effect, "history", input)).toEqual({
        ...STAYED,
        written: [input.path],
        shown: "page b",
        path: "/b",
        left: ["/a"],
        refused: [],
      });
    });
  });
});
