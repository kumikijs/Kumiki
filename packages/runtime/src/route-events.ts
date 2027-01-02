import {
  type AppShape,
  collectThrows,
  type ParsedRoute,
  type ReducerSpec,
  type RouteEventHost,
  type RouteEvents,
  rethrowCollected,
  routeChain,
  userPanicInfo,
} from "./core.ts";

/**
 * The reducers on `route.<kind>` of `route` and of the route it is nested in, outermost first, and
 * innermost first for a `leave`: a route is left in the reverse of its entry order.
 */
export function reducersOnRoute(
  app: Pick<AppShape, "reducers">,
  kind: "enter" | "leave" | "error",
  route: ParsedRoute,
): { reducer: ReducerSpec; pattern: string; name: string }[] {
  const chain = routeChain(route);
  if (kind === "leave") chain.reverse();
  return chain.flatMap((pattern) => {
    const name = `route.${kind}(${JSON.stringify(pattern)})`;
    return app.reducers
      .filter(({ event }) => event.kind === "lifecycle" && event.name === name)
      .map((reducer) => ({ reducer, pattern, name }));
  });
}

/** Runs the reducers of an app that are on a `route.enter`, a `route.leave` or a `route.error`. */
export function routeEvents({
  app,
  slots,
  applyReducer,
  reportFailure,
}: RouteEventHost): RouteEvents {
  let handlingError = false;

  return {
    // `current` turns false once a navigation one of these reducers emitted has superseded the
    // move, so the rest of the chain does not run against a route the app has already left. Until
    // then each runs whatever the ones before it threw, as the reducers on any lifecycle event do.
    fire(kind, route, current, { move, done } = {}) {
      const failed: unknown[] = [];
      for (const { reducer } of reducersOnRoute(app, kind, route)) {
        if (!current()) break;
        if (done?.has(reducer.name)) continue;
        collectThrows(failed, () => applyReducer(reducer, { $route: route }, undefined, move));
      }
      rethrowCollected(`route.${kind} reducers threw`, failed);
    },

    fireError({ rec, episodeId }) {
      if (!app.routes || app.routes.length === 0) return false;
      const cur = slots.route as ParsedRoute | undefined;
      if (!cur?.pattern) return false;
      const handlers = reducersOnRoute(app, "error", cur);
      if (handlers.length === 0) return false;
      const info = userPanicInfo(rec, rec.location ?? "render", episodeId);
      handlingError = true;
      try {
        for (const { reducer, pattern } of handlers) {
          // A throw past its body, such as the dispatch of what it emitted, is reported as a panic
          // in its body is, and the next one still runs.
          const ownFailure = (e: unknown): void => reportFailure(reducer, e);
          try {
            applyReducer(reducer, { $event: { ...info, pattern }, $route: cur }, ownFailure);
          } catch (e) {
            ownFailure(e);
          }
        }
      } finally {
        handlingError = false;
      }
      return true;
    },

    handlingError: () => handlingError,
  };
}
