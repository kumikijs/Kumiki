import type { AppShape, MountedApp, OutletFill, RouteEntry, TileNode } from "@kumikijs/runtime";
import { KumikiPanic, mount } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

const text = (t: string): TileNode => ({ kind: "text", text: t, props: {} });
const outlet = (): TileNode => ({ kind: "route-outlet", children: [], props: {} });

/** An app whose only route is a `/shell/*` parent with one `/shell/a` child. */
function shellApp(parent: RouteEntry["tile"], child: RouteEntry): AppShape {
  return bareApp({
    routes: [
      { pattern: "/shell/*", name: "Shell", tile: parent, subRoutes: [child] },
      { pattern: "/404", name: "NotFound", tile: () => text("nf") },
    ],
    root: () => text(""),
  });
}

describe("a hand-built route entry and the outlet fill", () => {
  let host: HTMLElement | undefined;
  let disposeFn: (() => void) | undefined;
  afterEach(() => {
    disposeFn?.();
    disposeFn = undefined;
    host?.remove();
    host = undefined;
    vi.restoreAllMocks();
  });

  const mountAt = (app: AppShape, path: string): HTMLElement => {
    host = freshRoot();
    disposeFn = mount(app, host, { router: "memory", initialPath: path }).dispose;
    return host;
  };

  it("builds the child inside a parent that calls the fill around its tree", () => {
    const parent = (fill?: OutletFill): TileNode => {
      try {
        return (fill as OutletFill)({
          kind: "column",
          children: [text("frame"), outlet()],
          props: {},
        });
      } catch (e) {
        return text(`shell caught ${(e as Error).message}`);
      }
    };
    const child: RouteEntry = {
      pattern: "/shell/a",
      name: "Boom",
      tile: () => {
        throw new KumikiPanic("boom");
      },
    };
    const root = mountAt(shellApp(parent, child), "/shell/a");
    expect(root.textContent).toBe("shell caught boom");
  });

  it("fills the outlet of a parent that declares no parameter, after it returns", () => {
    const parent = (): TileNode => ({
      kind: "column",
      children: [text("frame "), outlet()],
      props: {},
    });
    const child: RouteEntry = { pattern: "/shell/a", tile: () => text("child") };
    const root = mountAt(shellApp(parent, child), "/shell/a");
    expect(root.textContent).toBe("frame child");
    expect(root.querySelector('[data-kumiki-tile="route-outlet"]')?.textContent).toBe("child");
  });

  it("fills an outlet anywhere in the list a parent's body comes to", () => {
    const parent = (fill?: OutletFill): TileNode => ({
      kind: "box",
      children: (fill as OutletFill)([
        text("frame "),
        text("x "),
        { kind: "column", children: [outlet()], props: {} },
      ]),
      props: {},
    });
    const child: RouteEntry = { pattern: "/shell/a", tile: () => text("child") };
    const root = mountAt(shellApp(parent, child), "/shell/a");
    expect(root.textContent).toBe("frame x child");
    expect(root.querySelector('[data-kumiki-tile="route-outlet"]')?.textContent).toBe("child");
  });

  it("builds no child for a parent that takes the fill but never reached it", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const parent = (fill?: OutletFill): TileNode => {
      try {
        throw new KumikiPanic("shell body");
      } catch (e) {
        return text(`caught ${(e as Error).message}${fill === undefined ? " (no fill)" : ""}`);
      }
    };
    const child: RouteEntry = {
      pattern: "/shell/a",
      name: "Child",
      tile: () => {
        throw new Error("built the child after its section was replaced");
      },
    };
    const root = mountAt(shellApp(parent, child), "/shell/a");
    expect(root.textContent).toBe("caught shell body");
    expect(err).not.toHaveBeenCalled();
  });

  it("attributes a child's panic to the child's name, and leaves a named one alone", () => {
    const seen: (string | undefined)[] = [];
    const parent = (fill?: OutletFill): TileNode => {
      try {
        return (fill as OutletFill)(outlet());
      } catch (e) {
        seen.push((e as KumikiPanic).location);
        return text("caught");
      }
    };
    const unnamed: RouteEntry = {
      pattern: "/shell/a",
      name: "Boom",
      tile: () => {
        throw new KumikiPanic("boom");
      },
    };
    mountAt(shellApp(parent, unnamed), "/shell/a");
    disposeFn?.();
    host?.remove();

    const named: RouteEntry = {
      pattern: "/shell/a",
      name: "Boom",
      tile: () => {
        throw new KumikiPanic("boom", 'reducer "risky"');
      },
    };
    mountAt(shellApp(parent, named), "/shell/a");
    expect(seen).toEqual(["Boom", 'reducer "risky"']);
  });

  it("keeps a panic it cannot write to as the panic, not a TypeError", () => {
    const frozen = Object.freeze({ isKumikiPanic: true, message: "boom", location: undefined });
    let caught: unknown;
    const parent = (fill?: OutletFill): TileNode => {
      try {
        return (fill as OutletFill)(outlet());
      } catch (e) {
        caught = e;
        return text("caught");
      }
    };
    const child: RouteEntry = {
      pattern: "/shell/a",
      name: "Boom",
      tile: () => {
        throw frozen;
      },
    };
    const root = mountAt(shellApp(parent, child), "/shell/a");
    expect(caught).toBe(frozen);
    expect(root.textContent).toBe("caught");
  });

  it.each<[string, (fill: OutletFill) => TileNode, string]>([
    ["one node", (fill) => fill(text("frame")), "frame"],
    [
      "a list",
      (fill) => ({ kind: "box", children: fill([text("a "), text("b")]), props: {} }),
      "a b",
    ],
    ["nothing", (fill) => ({ kind: "box", children: fill(null) ?? [], props: {} }), ""],
  ])("tells once of a parent that comes to %s with no outlet for the matched child", (_what, tree, shown) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const parent = (fill?: OutletFill): TileNode => tree(fill as OutletFill);
    const draw = vi.fn(() => text("child"));
    const child: RouteEntry = { pattern: "/shell/a", name: "Child", tile: draw };
    const app = shellApp(parent, child);
    const root = mountAt(app, "/shell/a");
    (app as MountedApp)._rerender();
    expect(root.textContent).toBe(shown);
    expect(draw).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(
      'sub-route "/shell/a" of "/shell/*" is not shown while tile "Shell" renders no route-outlet',
    );
  });
});
