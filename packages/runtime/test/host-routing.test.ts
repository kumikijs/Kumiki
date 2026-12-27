import {
  type AppShape,
  type LocationLike,
  type MountedApp,
  mount,
  mountCore,
  type NavContext,
  type ParsedRoute,
  type RoutingImpl,
  routing,
  textTiles,
} from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

/** Routing a host wrote as a class: its methods are on the prototype, where a spread finds none. */
class HostRouting implements RoutingImpl {
  createRouter(mode: "history" | "memory" | undefined, initialPath?: string) {
    return routing.createRouter(mode, initialPath);
  }
  parseLocation(routes: AppShape["routes"], loc: LocationLike) {
    return routing.parseLocation(routes, loc);
  }
  notFound(loc: LocationLike) {
    return routing.notFound(loc);
  }
  matchPattern(pattern: string, path: string) {
    return routing.matchPattern(pattern, path);
  }
  findRedirect(routes: AppShape["routes"], loc: LocationLike) {
    return routing.findRedirect(routes, loc);
  }
  href(route: ParsedRoute) {
    return routing.href(route);
  }
  jump(from: ParsedRoute, to: ParsedRoute, root: Node) {
    return routing.jump(from, to, root);
  }
  installNavEffects(app: AppShape, nav: NavContext) {
    routing.installNavEffects(app, nav);
  }
}

describe("routing a host brings", () => {
  it.each([
    ["mount", mount],
    ["mountCore", mountCore],
  ])("opens the app on its route and follows a move, handed to %s", (_name, start) => {
    const page = (text: string) => () => ({ kind: "text" as const, text });
    const app = bareApp({
      caps: ["nav.push"],
      routes: [
        { pattern: "/a", tile: page("page a") },
        { pattern: "/b", tile: page("page b") },
        { pattern: "/404", tile: page("not found") },
      ],
    });
    const root = freshRoot();
    const handle = start(app, root, {
      routing: new HostRouting(),
      router: "memory",
      initialPath: "/a",
      tiles: textTiles,
    });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    expect(root.textContent).toBe("page a");

    (app as MountedApp)._navigate("/b");
    expect(root.textContent).toBe("page b");
  });

  it("that cannot resolve the location opens an app of one page on its page", () => {
    class Lost extends HostRouting {
      override parseLocation(): ParsedRoute {
        throw new Error("lost");
      }
    }
    const app = bareApp({
      routes: [
        {
          pattern: "/",
          everyPath: true,
          tile: () => ({ kind: "text", text: `at ${(app.live?.route as ParsedRoute).pattern}` }),
        },
      ],
    });
    const root = freshRoot();
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const handle = mount(app, root, {
      routing: new Lost(),
      router: "memory",
      initialPath: "/a",
      tiles: textTiles,
    });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
      reported.mockRestore();
    });
    expect(root.textContent).toBe("at /");
    expect(reported.mock.calls.flat().join(" ")).toContain("lost");
  });
});
