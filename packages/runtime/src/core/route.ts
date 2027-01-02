import { isPanic } from "./panic.ts";
import {
  type AppShape,
  NONE,
  type OutletFill,
  type ParsedRoute,
  type RouteEntry,
  type TileNode,
} from "./types.ts";

export function emptyRoute(): ParsedRoute {
  return { path: "/", pattern: "/", params: {}, query: {}, "query-all": {}, hash: NONE };
}

/** The pattern of the entry that owns the paths no other matches. */
export function unmatchedPattern(routes: AppShape["routes"]): string {
  return routes?.find((r) => "everyPath" in r)?.pattern ?? "/404";
}

/** The patterns a route lifecycle reducer can name while `route` is shown, outermost first. */
export function routeChain(route: ParsedRoute): string[] {
  const child = route.childPattern;
  // A sub-route keyed like its parent names the parent's own pattern, which the chain holds once.
  return child === undefined || child === route.pattern ? [route.pattern] : [route.pattern, child];
}

/**
 * Whether `child` was drawn into an outlet of `nodes`: a node, a list of nodes, or nothing, as a
 * parent whose body is a `for` or a `when` has no single root to search. One that has no outlet
 * may be a gate, and what the child reads is not there yet, so the child is drawn for an outlet only.
 */
function injectRouteOutlet(
  nodes: TileNode | readonly TileNode[] | null,
  child: () => TileNode,
): boolean {
  if (nodes === null || typeof nodes !== "object") return false;
  if (isNodeList(nodes)) return nodes.some((node) => injectRouteOutlet(node, child));
  if (nodes.kind === "route-outlet") {
    nodes.children = [child()];
    return true;
  }
  const children = (nodes as { children?: TileNode[] }).children;
  return Array.isArray(children) && injectRouteOutlet(children, child);
}

const isNodeList = (tree: TileNode | readonly TileNode[]): tree is readonly TileNode[] =>
  Array.isArray(tree);

/** The sub-routes of each app that have been told of. */
const HIDDEN = new WeakMap<AppShape, Set<RouteEntry>>();

/** Says, once, that `parent` shows no `child`: an outlet behind a gate is as written, and one that never comes is not. */
function tellHidden(app: AppShape, parent: RouteEntry, child: RouteEntry): void {
  const told = HIDDEN.get(app) ?? new Set();
  HIDDEN.set(app, told);
  if (told.has(child)) return;
  told.add(child);
  console.warn(
    `[kumiki] sub-route "${child.pattern}" of "${parent.pattern}" is not shown while tile "${parent.name ?? parent.pattern}" renders no route-outlet`,
  );
}

export function pickRootTile(app: AppShape, slotValues: Record<string, unknown>): TileNode {
  if (app.routes && app.routes.length > 0) {
    const cur = slotValues.route as ParsedRoute;
    for (const r of app.routes) {
      if (r.pattern === cur.pattern && "tile" in r) {
        const childEntry =
          cur.childPattern && r.subRoutes
            ? r.subRoutes.find(
                (sr): sr is RouteEntry => "tile" in sr && sr.pattern === cur.childPattern,
              )
            : undefined;
        if (!childEntry) return routeTree(r, keepTree);
        const fill: OutletFill = (tree) => {
          if (!injectRouteOutlet(tree, () => routeTree(childEntry, keepTree))) {
            tellHidden(app, r, childEntry);
          }
          return tree;
        };
        const root = routeTree(r, fill);
        return r.tile.length === 0 ? fill(root) : root;
      }
    }
    const fallback = unmatchedPattern(app.routes);
    for (const r of app.routes) {
      if (r.pattern === fallback && "tile" in r) return routeTree(r, keepTree);
    }
  }
  return app.root ? app.root() : { kind: "text", text: "(no root)" };
}

/** The fill for a factory whose outlet has nothing to show (or that has none). */
const keepTree: OutletFill = (tree) => tree;

function routeTree(entry: RouteEntry, fill: OutletFill): TileNode {
  try {
    return entry.tile(fill);
  } catch (e) {
    if (isPanic(e) && entry.name !== undefined) {
      try {
        if (e.location === undefined) e.location = entry.name;
      } catch {
        // host-frozen panic: attribution is best-effort
      }
    }
    throw e;
  }
}
