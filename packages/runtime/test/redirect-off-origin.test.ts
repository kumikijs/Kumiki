import type { AppShape } from "@kumikijs/runtime";
import { mount, renderToString, routing } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { splitPath } from "../src/router.ts";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";

type Routes = NonNullable<AppShape["routes"]>;

const page = (text: string) => () => ({ kind: "text" as const, text, props: {} });

const report = (chain: string): string =>
  `[kumiki] redirect to another origin: ${chain} — stopped, no redirect applied`;

/**
 * A route table the compiler would refuse, as the runtime API can still be handed one: `/` and
 * `/away` redirect to `target`, `/b` reaches it through `/away`, and `/s/away` does from a
 * `sub-routes` map.
 */
function routesTo(target: string): Routes {
  return [
    { pattern: "/", redirectTo: target },
    { pattern: "/away", redirectTo: target },
    { pattern: "/b", redirectTo: "/away" },
    { pattern: "/home", tile: page("home") },
    {
      pattern: "/s/*",
      tile: page("section"),
      subRoutes: [
        { pattern: "/s/away", redirectTo: target },
        { pattern: "/s", tile: page("section home") },
      ],
    },
    { pattern: "/404", tile: page("not found") },
  ];
}

const appTo = (target: string): AppShape =>
  bareApp({ slots: { route: { value: null } }, routes: routesTo(target) });

const TARGETS = [
  "https://example.com/away",
  "//cdn.example.com/a",
  "mailto:me@example.com",
  "http://[",
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a redirect whose target names another origin", () => {
  it.each(TARGETS)("to %s is stopped and reported, and applies no redirect", (target) => {
    const errors = captureConsole();
    expect(routing.findRedirect(routesTo(target), splitPath("/"))).toBeNull();
    expect(errors).toEqual([report(`/ ->> ${target}`)]);
  });

  it("stops the chain that reaches it, applying none of it", () => {
    const errors = captureConsole();
    const target = "https://example.com/away";
    expect(routing.findRedirect(routesTo(target), splitPath("/b"))).toBeNull();
    expect(errors).toEqual([report(`/b ->> /away ->> ${target}`)]);
  });

  it("is stopped the same way in a sub-routes map", () => {
    const errors = captureConsole();
    const target = "https://example.com/away";
    expect(routing.findRedirect(routesTo(target), splitPath("/s/away"))).toBeNull();
    expect(errors).toEqual([report(`/s/away ->> ${target}`)]);
  });

  it("leaves a redirect to a path of this origin to land", () => {
    const errors = captureConsole();
    expect(routing.findRedirect(routesTo("/home"), splitPath("/b"))).toBe("/home");
    expect(errors).toEqual([]);
  });
});

describe("an app whose route table redirects to another origin", () => {
  it.each(TARGETS)("mounts under the history router at / with %s, on the /404 tile", (target) => {
    const errors = captureConsole();
    window.history.replaceState(null, "", "/");
    const root = freshRoot();
    const { dispose } = mount(appTo(target), root);
    onTestFinished(() => {
      dispose();
      root.remove();
    });
    expect(root.textContent).toBe("not found");
    expect(window.location.pathname).toBe("/");
    expect(errors).toEqual([report(`/ ->> ${target}`)]);
  });

  it.each(
    TARGETS,
  )("mounts under the memory router at /away with %s, on the /404 tile", (target) => {
    const errors = captureConsole();
    const root = freshRoot();
    const app = appTo(target);
    const { dispose } = mount(app, root, { router: "memory", initialPath: "/away" });
    onTestFinished(() => {
      dispose();
      root.remove();
    });
    expect(root.textContent).toBe("not found");
    expect((app.live?.route as { path: string }).path).toBe("/away");
    expect(errors).toEqual([report(`/away ->> ${target}`)]);
  });

  it.each([
    ["with the routing module", { routing }],
    ["without it", {}],
  ])("is served at the path asked for by renderToString %s", async (_how, options) => {
    const errors = captureConsole();
    const target = "https://example.com/away";
    const out = await renderToString(appTo(target), { route: "/away", ...options });
    expect(out.snapshot.route).toBe("/away");
    expect(errors).toEqual([report(`/away ->> ${target}`)]);
  });
});
