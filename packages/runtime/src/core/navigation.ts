import { collectThrows, rethrowCollected } from "./collect-throws.ts";
import {
  type AppShape,
  type HoldLeave,
  NONE,
  type ParsedRoute,
  type RouteEntry,
  type Router,
  type RoutingImpl,
} from "./types.ts";

/** A move a leave guard's `confirm` holds, and how to close every dialog its guards opened. */
type HeldMove = { oldRoute: ParsedRoute; newRoute: ParsedRoute; closes: (() => void)[] };

export type Navigation = {
  navigate(path: string, replace: boolean): void;
  back(): void;
  /** Called by every `confirm` modal as it opens; see `HoldLeave`. */
  holdLeave: HoldLeave;
  /** Called for every emitted effect, so a `confirm` raised while leaving holds the navigation. */
  noteEmit(effect: string): void;
  /** Read the initial location and follow out-of-band changes (browser back/forward). */
  start(): void;
  dispose(): void;
};

export function createNavigation(deps: {
  app: AppShape;
  slots: Record<string, unknown>;
  routing: RoutingImpl | undefined;
  router: Router | null;
  /** Where an in-page jump looks up the element its hash names. */
  root: Node;
  /** Runs the event's reducers for `route`'s chain while `current()` holds. */
  fireRouteEvent: (kind: "enter" | "leave", route: ParsedRoute, current: () => boolean) => void;
  render: () => void;
}): Navigation {
  const { app, slots, routing, router, root, fireRouteEvent, render } = deps;
  let pendingLeave: HeldMove | null = null;
  let leaving: HeldMove | null = null;
  // Bumped by every sync, so one that a leave guard's own navigation overtook stops there.
  let generation = 0;
  const scrollSaved = new Map<string, { x: number; y: number }>();
  let lastNavSource: "push" | "replace" | "pop" = "push";
  let unsubscribe: (() => void) | undefined;

  /** What the throws of one move count as, named by the route it set out for. */
  const movingTo = (route: ParsedRoute): string =>
    `throws moving to ${routing ? routing.href(route) : route.path}`;

  /**
   * Whether `route` is still the route shown. A move made while another runs, such as a
   * `navigate` its reducers or its render emitted, replaces it, and has scrolled for itself.
   */
  const shown = (route: ParsedRoute): boolean => slots.route === route;

  // A `route.enter` reducer that throws past its body has still entered the route, so the move
  // scrolls and renders before what threw is handed on, and a scroll that throws still renders.
  const enter = (route: ParsedRoute): void => {
    slots.route = route;
    const failed: unknown[] = [];
    collectThrows(failed, () => fireRouteEvent("enter", route, () => shown(route)));
    if (shown(route)) collectThrows(failed, () => applyScrollFor(route));
    collectThrows(failed, render);
    rethrowCollected(movingTo(route), failed);
  };

  /** A move within the page shown runs no `route.enter` and no scroll to the top; `scroll` runs once the page has rendered. */
  const stay = (route: ParsedRoute, scroll: () => void): void => {
    slots.route = route;
    // A render whose `tile.mount` or `tile.unmount` reducers threw has still shown the page, so
    // the move scrolls before what threw is handed on.
    const failed: unknown[] = [];
    collectThrows(failed, render);
    if (shown(route)) collectThrows(failed, scroll);
    rethrowCollected(movingTo(route), failed);
  };

  const closeAll = (move: HeldMove | null): void => {
    for (const close of move?.closes ?? []) close();
  };

  function syncRouteFromLocation(): void {
    if (!routing || !router) return;
    const gen = ++generation;
    // A navigation while a move is held replaces it. The held move never committed, so this one
    // starts from the route still shown.
    const dropped = pendingLeave;
    pendingLeave = null;
    closeAll(dropped);
    const redirectTo = routing.findRedirect(app.routes, router.read());
    if (redirectTo !== null) router.replace(redirectTo);
    const oldRoute = slots.route as ParsedRoute;
    const newRoute = routing.parseLocation(app.routes, router.read());
    // Back to the location still shown only withdraws the held move: nothing was left, so
    // nothing is entered.
    if (dropped && oldRoute && routing.href(newRoute) === routing.href(oldRoute)) {
      slots.route = newRoute;
      render();
      return;
    }
    if (oldRoute && typeof window !== "undefined") {
      const x = typeof window.scrollX === "number" ? window.scrollX : 0;
      const y = typeof window.scrollY === "number" ? window.scrollY : 0;
      scrollSaved.set(routing.href(oldRoute), { x, y });
    }
    // A `route.leave` reducer that throws past its body decides nothing: the move is held or made
    // as it would have been, and what it threw is handed on after that.
    const failed: unknown[] = [];
    const handOn = (): void => rethrowCollected(movingTo(newRoute), failed);
    if (oldRoute && oldRoute.path !== newRoute.path) {
      const move: HeldMove = { oldRoute, newRoute, closes: [] };
      leaving = move;
      collectThrows(failed, () => fireRouteEvent("leave", oldRoute, () => gen === generation));
      leaving = null;
      // A guard's own navigation ran its sync inside the one above, and that one has the last word.
      if (gen !== generation) {
        handOn();
        return;
      }
      if (pendingLeave === move) {
        collectThrows(failed, render);
        handOn();
        return;
      }
    }
    collectThrows(failed, () => {
      const jump = routing.jump(oldRoute, newRoute, root);
      const page = (r: ParsedRoute): string => routing.href({ ...r, hash: NONE });
      if (lastNavSource === "pop" && oldRoute && page(oldRoute) === page(newRoute)) {
        // Back or Forward between two entries of one page moves within it, as a browser does
        // between a document's fragments: to where that entry was left, else to its element.
        stay(newRoute, () => {
          if (!restoreScrollFor(newRoute)) jump?.();
        });
      } else if (jump) {
        stay(newRoute, jump);
      } else {
        enter(newRoute);
      }
    });
    handOn();
  }

  function findRouteEntry(route: ParsedRoute): RouteEntry | undefined {
    for (const r of app.routes ?? []) {
      if ("redirectTo" in r || r.pattern !== route.pattern) continue;
      if (route.childPattern && r.subRoutes) {
        for (const sr of r.subRoutes) {
          if (!("redirectTo" in sr) && sr.pattern === route.childPattern) return sr;
        }
      }
      return r;
    }
    return undefined;
  }

  function resolveLeave(p: HeldMove, outcome: "yes" | "no"): void {
    if (pendingLeave !== p) return;
    pendingLeave = null;
    // One answer settles the move, so the other guards' dialogs close unanswered.
    closeAll(p);
    if (outcome === "yes") {
      enter(p.newRoute);
      return;
    }
    // `replace` notifies no subscriber, so the leave guard does not run again.
    if (routing) router?.replace(routing.href(p.oldRoute));
    slots.route = p.oldRoute;
    render();
  }

  function applyScrollFor(route: ParsedRoute): void {
    if (typeof window === "undefined" || typeof window.scrollTo !== "function") return;
    if (findRouteEntry(route)?.scrollRestoration === false) return;
    const saved = lastNavSource === "pop" ? scrollSaved.get(routing?.href(route) ?? "") : undefined;
    window.scrollTo(saved?.x ?? 0, saved?.y ?? 0);
  }

  /**
   * Return to the position `route`'s URL was left at. False when none is kept for it, so the
   * caller scrolls instead; a route with `scroll-restoration = false` stays where it is.
   */
  function restoreScrollFor(route: ParsedRoute): boolean {
    if (findRouteEntry(route)?.scrollRestoration === false) return true;
    const saved = scrollSaved.get(routing?.href(route) ?? "");
    if (!saved || typeof window === "undefined" || typeof window.scrollTo !== "function") {
      return false;
    }
    window.scrollTo(saved.x, saved.y);
    return true;
  }

  return {
    navigate(path, replace) {
      if (!router) return;
      lastNavSource = replace ? "replace" : "push";
      if (replace) router.replace(path);
      else router.push(path);
      syncRouteFromLocation();
    },
    back() {
      router?.back();
    },
    // A modal opens inside the dispatch that emitted its `confirm`, so one opening while the
    // guards run is a guard's own, and a `confirm` another reducer opens later cannot settle it.
    holdLeave(close) {
      const move = leaving;
      if (!move || pendingLeave !== move) return undefined;
      move.closes.push(close);
      return (outcome) => resolveLeave(move, outcome);
    },
    noteEmit(effect) {
      // Held before the dispatch, so the modal the confirm opens finds the move it answers.
      if (leaving && effect === "confirm") pendingLeave = leaving;
    },
    start() {
      if (!routing || !router || !app.routes || app.routes.length === 0) return;
      if (typeof history !== "undefined" && "scrollRestoration" in history) {
        try {
          history.scrollRestoration = "manual";
        } catch {
          // Some embedded contexts (sandboxed iframes) forbid the write.
        }
      }
      const redirectTo = routing.findRedirect(app.routes, router.read());
      if (redirectTo !== null) router.replace(redirectTo);
      slots.route = routing.parseLocation(app.routes, router.read());
      unsubscribe = router.subscribe(() => {
        lastNavSource = "pop";
        syncRouteFromLocation();
      });
    },
    dispose() {
      unsubscribe?.();
      // A dialog left open would outlive the app, and its answer would still move the router.
      const held = pendingLeave;
      pendingLeave = null;
      closeAll(held);
    },
  };
}
