import { arriveAt } from "./arrival.ts";
import {
  type AppShape,
  collectThrows,
  type HoldLeave,
  type LocationLike,
  NONE,
  type ParsedRoute,
  type RouteEntry,
  type RouteEvents,
  type Router,
  type RoutingImpl,
  rethrowCollected,
  unmatchedPattern,
  whenInPage,
} from "./core.ts";
import { BASE_ORIGIN } from "./route-target.ts";

/** How a move was made: a `navigate`, a `navigate-replace`, or Back or Forward. */
type NavSource = "push" | "replace" | "pop";

/**
 * A move a leave guard's `confirm` holds, how it was made, and how to close every dialog its
 * guards opened.
 */
type HeldMove = {
  /** The `generation` this move set out as. */
  gen: number;
  oldRoute: ParsedRoute;
  newRoute: ParsedRoute;
  source: NavSource;
  /** Has the history at the entry the move leads to. */
  commit: () => void;
  closes: (() => void)[];
};

/** Something to run once the browser is back at the page shown. `drop` gives it up. */
type Turn = { run: () => void; drop: () => void };

/** What threw while the route the app mounts at was resolved, and the location it was read at. */
export type StartFailure = { location: string; thrown: unknown };

export type Navigation = {
  /**
   * Answers nothing where the move has set out, and otherwise what settles once it has, or once
   * another has taken its place.
   */
  navigate(path: string, replace: boolean): Promise<void> | undefined;
  back(): Promise<void> | undefined;
  /**
   * Backs the `_holdLeave` seam every `confirm` modal calls as it opens. `emittedFor` is the move
   * whose leave guard is dispatching that `confirm`, if one is; see `HoldLeave`.
   */
  holdLeave(close: () => void, emittedFor: object | undefined): ReturnType<HoldLeave>;
  /**
   * Read the initial location and follow out-of-band changes (browser back/forward). A location
   * that cannot be resolved puts the app on its `/404` page, and what threw is handed back for the
   * mount to report once the app is on that page.
   */
  start(): StartFailure | undefined;
  /**
   * Run `route.enter` for the route the app opened on. A move made since `start` that entered a
   * route has left that one and run its own `route.enter`, so nothing more is owed. The reducers
   * named in `done` have run on the server.
   */
  enterInitial(done: ReadonlySet<string>): void;
  dispose(): void;
};

export function createNavigation(deps: {
  app: AppShape;
  slots: Record<string, unknown>;
  routing: RoutingImpl;
  router: Router;
  /** Where an in-page jump looks up the element its hash names. */
  root: Node;
  /**
   * Runs the event's reducers for `route`'s chain while `current()` holds, dispatching what they
   * emit for `move`, the move leaving `route`. Left out for an app with no reducer on one.
   */
  fireRouteEvent: RouteEvents["fire"] | undefined;
  render: () => void;
}): Navigation {
  const { app, slots, routing, router, root, fireRouteEvent, render } = deps;
  let pendingLeave: HeldMove | null = null;
  let leaving: HeldMove | null = null;
  // Bumped by every move, so one that a leave guard's own navigation overtook stops there.
  let generation = 0;
  const scrollSaved = new Map<string, { x: number; y: number }>();
  /** The history entry of the page shown. */
  let shownEntry: string | undefined;
  /**
   * Whether the browser is at another entry than the page shown: a Back or Forward has moved it by
   * the time the app hears of one, and it stays there while a leave guard holds that move.
   */
  let astray = false;
  /** What waits for the return to the page shown to settle, while one is under way. */
  let returning: Turn[] | null = null;
  let disposed = false;
  let giveScrollBack: (() => void) | undefined;
  let unsubscribe: (() => void) | undefined;
  /** Whether a move has entered a route. A move within the page shown enters none. */
  let entered = false;

  const entryNow = (): string | undefined => router.entry?.();

  /** The location `target` leads to. */
  const located = (target: string): LocationLike => {
    if (router.locate) return router.locate(target);
    const { pathname, search, hash } = router.read();
    return new URL(target, BASE_ORIGIN + pathname + search + hash);
  };

  /** What the throws of one move count as, named by the route it set out for. */
  const movingTo = (route: ParsedRoute): string => `throws moving to ${routing.href(route)}`;

  /**
   * Whether `route` is still the route shown. A move made while another runs, such as a
   * `navigate` its reducers or its render emitted, replaces it, and has scrolled for itself.
   */
  const shown = (route: ParsedRoute): boolean => slots.route === route;

  /**
   * Whether `a` and `b` are one route at one path. They differ at one path only when `a` is the
   * `/404` page a location that could not be resolved opened on, and `b` is what it resolves to.
   */
  const sameRoute = (a: ParsedRoute, b: ParsedRoute): boolean =>
    a.path === b.path && a.pattern === b.pattern && a.childPattern === b.childPattern;

  // A `route.enter` reducer that throws past its body has still entered the route, so the move
  // scrolls and renders before what threw is handed on, and a scroll that throws still renders.
  const enter = (route: ParsedRoute, source: NavSource): void => {
    entered = true;
    const scroll = scrollInto(route, source);
    const left = slots.route as ParsedRoute;
    // An app of one page is the same page wherever its host moves.
    const moved = !isOnePage && !sameRoute(left, route);
    const arrive = moved ? arriveAt(app, left, route, source) : undefined;
    slots.route = route;
    const failed: unknown[] = [];
    collectThrows(failed, () => fireRouteEvent?.("enter", route, () => shown(route)));
    if (shown(route)) collectThrows(failed, scroll);
    collectThrows(failed, render);
    // A modal that the page opens or closes takes the focus, or gives it back, in a microtask.
    if (arrive) {
      queueMicrotask(() => {
        if (!disposed && shown(route)) arrive();
      });
    }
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

  /** Keep where the window is as where `route`'s URL was left. */
  const leaveScrollAt = (route: ParsedRoute): void => {
    if (typeof window === "undefined") return;
    const x = typeof window.scrollX === "number" ? window.scrollX : 0;
    const y = typeof window.scrollY === "number" ? window.scrollY : 0;
    scrollSaved.set(routing.href(route), { x, y });
  };

  /** The move the guards hold, or are deciding on, if there is one. */
  function moveUnderWay(): HeldMove | null {
    if (pendingLeave) return pendingLeave;
    return leaving?.gen === generation ? leaving : null;
  }

  /** Gives up the move under way, if there is one, and says whether a leave guard held it. */
  function withdraw(): boolean {
    generation++;
    const held = pendingLeave;
    pendingLeave = null;
    closeAll(held);
    return held !== null;
  }

  /**
   * Runs `go` with the browser at the entry of the page shown. A browser takes its time to go back
   * there, so what is asked for meanwhile waits its turn, and what `go` throws is its promise's.
   */
  function fromShown(go: () => void): Promise<void> | undefined {
    if (!returning && !astray) {
      go();
      return undefined;
    }
    return new Promise((resolve, reject) => {
      const run = (): void => {
        try {
          go();
          resolve();
        } catch (thrown) {
          reject(thrown);
        }
      };
      const turn: Turn = { run, drop: resolve };
      if (returning) returning.push(turn);
      else returnToShown([turn]);
    });
  }

  function returnToShown(waiting: Turn[]): void {
    returning = waiting;
    const settled = (there: boolean): void => {
      if (disposed) return;
      returning = null;
      astray = false;
      const failed: unknown[] = [];
      if (!there) {
        collectThrows(failed, () => router.replace(routing.href(slots.route as ParsedRoute)));
        shownEntry = entryNow();
      }
      for (const { run } of waiting) run();
      rethrowCollected("throws going back to the page shown", failed);
    };
    if (router.returnTo) router.returnTo(shownEntry, settled);
    else settled(false);
  }

  function dropWaiting(): void {
    const waiting = returning;
    returning = null;
    for (const { drop } of waiting ?? []) drop();
  }

  /**
   * Set out for the location `target` leads to, or for the one Back or Forward has the browser at.
   * The history is written only once no leave guard holds the move, so a move given up leaves it
   * as it was. `withdrew` says that a held move was given up for this one before the browser was
   * back at the page shown.
   */
  function setOut(how: NavSource, target?: string, withdrew = false): void {
    // The entry a push has yet to add is the one a replace of its page takes the place of.
    const source = how === "replace" && moveUnderWay()?.source === "push" ? "push" : how;
    const dropped = withdraw() || withdrew;
    const gen = generation;
    const asked = target === undefined ? router.read() : located(target);
    const redirectTo = routing.findRedirect(app.routes, asked);
    const oldRoute = slots.route as ParsedRoute;
    const newRoute = routing.parseLocation(
      app.routes,
      redirectTo === null ? asked : located(redirectTo),
    );
    const commit = (): void => {
      const to = redirectTo ?? target;
      try {
        if (to !== undefined) {
          if (source === "push") router.push(to);
          else router.replace(to);
        }
      } finally {
        shownEntry = entryNow();
        astray = false;
      }
    };
    // To the location still shown, it only withdraws the held move: nothing was left, so
    // nothing is entered, and the route shown is still the one a move under way scrolls for.
    if (dropped && oldRoute && routing.href(newRoute) === routing.href(oldRoute)) {
      if (source === "pop") commit();
      render();
      return;
    }
    if (source === "pop") astray = true;
    if (oldRoute) leaveScrollAt(oldRoute);
    // A `route.leave` reducer that throws past its body decides nothing: the move is held or made
    // as it would have been, and what it threw is handed on after that.
    const failed: unknown[] = [];
    const handOn = (): void => rethrowCollected(movingTo(newRoute), failed);
    if (oldRoute && !sameRoute(oldRoute, newRoute)) {
      const move: HeldMove = { gen, oldRoute, newRoute, source, commit, closes: [] };
      leaving = move;
      collectThrows(failed, () =>
        fireRouteEvent?.("leave", oldRoute, () => gen === generation, { move }),
      );
      leaving = null;
      // A guard's own navigation set out inside the call above, and that one has the last word.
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
    // The route has been left, so it is moved on from even where the browser refuses the write.
    collectThrows(failed, commit);
    collectThrows(failed, () => {
      // A move to another route enters it, even at the URL shown.
      const within = oldRoute !== undefined && sameRoute(oldRoute, newRoute);
      const jump = within ? routing.jump(oldRoute, newRoute, root) : undefined;
      const page = (r: ParsedRoute): string => routing.href({ ...r, hash: NONE });
      if (source === "pop" && within && page(oldRoute) === page(newRoute)) {
        // Back or Forward between two entries of one page moves within it, as a browser does
        // between a document's fragments: to where that entry was left, else to its element.
        const restore = restoreScrollFor(newRoute);
        stay(newRoute, () => (restore ? restore() : jump?.()));
      } else if (jump) {
        stay(newRoute, jump);
      } else {
        enter(newRoute, source);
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

  // An app of one page makes no move, so every entry in the history is its host's, and the browser
  // keeps the scroll of each.
  const isOnePage = app.routes?.some((r) => "everyPath" in r) ?? false;

  const keepsScroll = (route: ParsedRoute): boolean =>
    isOnePage || findRouteEntry(route)?.scrollRestoration === false;

  function resolveLeave(p: HeldMove, outcome: "yes" | "no"): void {
    if (pendingLeave !== p) return;
    pendingLeave = null;
    // One answer settles the move, so the other dialogs holding it close unanswered.
    closeAll(p);
    if (outcome === "yes") {
      // The page is left now, wherever the window was when the move was held.
      leaveScrollAt(p.oldRoute);
      const failed: unknown[] = [];
      collectThrows(failed, p.commit);
      collectThrows(failed, () => enter(p.newRoute, p.source));
      rethrowCollected(movingTo(p.newRoute), failed);
      return;
    }
    fromShown(() => undefined);
    render();
  }

  /**
   * The scroll of a move into `route`: back to where its URL was left for Back or Forward, else to
   * the top. Settled before the move's reducers run, since a navigation they emit that a leave
   * guard holds keeps a place for the page shown.
   */
  function scrollInto(route: ParsedRoute, source: NavSource): () => void {
    const saved = source === "pop" ? scrollSaved.get(routing.href(route)) : undefined;
    return () => {
      if (typeof window === "undefined" || typeof window.scrollTo !== "function") return;
      if (keepsScroll(route)) return;
      window.scrollTo(saved?.x ?? 0, saved?.y ?? 0);
    };
  }

  /**
   * The return to the position `route`'s URL was left at, settled before the move renders, since a
   * navigation its render emits that a leave guard holds keeps a place for the page shown. Null
   * when none is kept for it, so the caller scrolls instead; a route that keeps the window's scroll
   * stays where it is.
   */
  function restoreScrollFor(route: ParsedRoute): (() => void) | null {
    if (keepsScroll(route)) return () => undefined;
    const saved = scrollSaved.get(routing.href(route));
    if (!saved || typeof window === "undefined" || typeof window.scrollTo !== "function") {
      return null;
    }
    return () => window.scrollTo(saved.x, saved.y);
  }

  return {
    navigate(path, replace) {
      const withdrew = astray && withdraw();
      return fromShown(() => setOut(replace ? "replace" : "push", path, withdrew));
    },
    back() {
      // A guard that goes back answers the move it was asked about, and going back from the page
      // shown would ask it again.
      const answered = leaving?.gen === generation;
      if (astray || answered) withdraw();
      return fromShown(() => {
        // Back from a page not gone to yet is the page shown.
        if (answered) render();
        else if (moveUnderWay()?.source === "push") {
          withdraw();
          render();
        } else {
          router.back();
        }
      });
    },
    // Only a guard's own modal holds the move (`HoldLeave` has the rule), and only until a
    // navigation made while the guards run replaces it: one within the route runs no guards and so
    // leaves `leaving` as it was, hence `gen`. Comparing with `leaving` is belt and braces, since
    // `emittedFor` is a move only inside `leaving = move`; it gives the opaque token a typed handle.
    holdLeave(close, emittedFor) {
      const move = leaving;
      if (!move || emittedFor !== move || move.gen !== generation) return undefined;
      pendingLeave = move;
      move.closes.push(close);
      return (outcome) => resolveLeave(move, outcome);
    },
    start() {
      if (!app.routes || app.routes.length === 0) return;
      if (!isOnePage && typeof history !== "undefined" && "scrollRestoration" in history) {
        try {
          const own = history.scrollRestoration;
          history.scrollRestoration = "manual";
          giveScrollBack = () => {
            history.scrollRestoration = own;
          };
        } catch {
          // Some embedded contexts (sandboxed iframes) forbid the write.
        }
      }
      // A route that cannot be resolved is one no route matches, so the app opens on its `/404`
      // page, at the location last read. With none read, there is no path either.
      let at: LocationLike | undefined;
      const read = (): LocationLike => {
        at = router.read();
        return at;
      };
      let failed: StartFailure | undefined;
      try {
        const redirectTo = routing.findRedirect(app.routes, read());
        if (redirectTo !== null) router.replace(redirectTo);
        slots.route = routing.parseLocation(app.routes, read());
      } catch (thrown) {
        const route = routing.notFound(at ?? { pathname: "/", search: "", hash: "" });
        slots.route = { ...route, pattern: unmatchedPattern(app.routes) };
        const location = at ? `route "${at.pathname}${at.search}${at.hash}"` : "route";
        failed = { location, thrown };
      }
      shownEntry = entryNow();
      unsubscribe = router.subscribe(() =>
        whenInPage(app, () => {
          // One that comes before the browser is back at the page shown has the last word.
          dropWaiting();
          setOut("pop");
        }),
      );
      return failed;
    },
    enterInitial(done) {
      if (entered || !app.routes || app.routes.length === 0) return;
      const initial = slots.route as ParsedRoute;
      fireRouteEvent?.("enter", initial, () => shown(initial), { done });
    },
    dispose() {
      disposed = true;
      unsubscribe?.();
      giveScrollBack?.();
      dropWaiting();
      // A dialog left open would outlive the app, and its answer would still move the router.
      const held = pendingLeave;
      pendingLeave = null;
      closeAll(held);
    },
  };
}
