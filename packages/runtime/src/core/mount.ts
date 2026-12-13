import type { EnvRead, EpisodeLogger } from "../episode.ts";
import { applyAppMeta } from "./app-meta.ts";
import { forgetMovedRefusals, forgetRefusedBindsWithin, submitHeldBy } from "./binding.ts";
import { collectThrows, rethrowCollected } from "./collect-throws.ts";
import {
  installLogEffect,
  makeCapabilityRegistry,
  makeEffectDispatcher,
  readStatus,
  withAnalyticsDefault,
  withPolicyKey,
} from "./effects.ts";
import { withEnvRecord } from "./env.ts";
import { restoreFocus, snapshotFocus } from "./focus.ts";
import { initEmitOf, slotLocation } from "./initial.ts";
import { collectMountedTiles, installLifecycleListeners } from "./lifecycle.ts";
import { ensureMotionStyles, setSettling } from "./motion.ts";
import { createNavigation, type StartFailure } from "./navigation.ts";
import {
  type EmitRefusal,
  type PanicRecord,
  panicInfo,
  renderPanicFallback,
  reportPanic,
  reportRefusedEmit,
  reportUnhandledEffectError,
  userPanicInfo,
} from "./panic.ts";
import { reconcileTree } from "./reconcile.ts";
import { makeReconcileDiag } from "./reconcile-diag.ts";
import { computeSlotDiffs, reportRejectedBatch, type SlotMeta, slotAccepts } from "./refinement.ts";
import {
  fromLogger,
  type RenderPanic,
  type RenderPanicSink,
  recordRenderPanic,
  registerAppRoot,
  unregisterAppRoot,
  withRenderingApp,
  withRenderingView,
} from "./rendering.ts";
import { emptyRoute, pickRootTile, routeChain } from "./route.ts";
import { useStyleRoot } from "./style-root.ts";
import { applyInitialTheme, maybeReapplyTheme, resolvedThemeName } from "./theme.ts";
import { makeMappingTileCtx, type TileElementMap } from "./tile-ctx.ts";
import {
  type AppShape,
  type CloseOnDispose,
  type EmitSpec,
  type HoldLeave,
  type InitEntry,
  type MountedApp,
  type MountHandle,
  type MountOptions,
  type NavContext,
  NONE,
  own,
  type ParsedRoute,
  type ReducerSpec,
  type Router,
  seedSlotDefaults,
  type TileNode,
} from "./types.ts";

const mountedShapes = new WeakMap<
  AppShape,
  { attach: (target: HTMLElement, served: boolean) => MountHandle }
>();

/** As many renders in a row as `tile.mount` and `tile.unmount` reducers may start: the redirect limit. */
const MAX_TILE_EVENT_RENDERS = 20;

/** `tile.mount("Panel")`, the event's name, as a program writes it: `tile.mount(Panel)`. */
const shownTileEvent = (name: string): string => name.replace(/\("(.*)"\)$/, "($1)");

const VIEW_REFUSED = [
  "hydrate",
  "ssrSnapshot",
  "bootstrapEpisode",
  "styleRoot",
  "styleHost",
] as const;

const VIEW_IGNORED = [
  "providers",
  "router",
  "initialPath",
  "episodeLogger",
  "onDiagnostic",
] as const;

function optionGiven(value: unknown): boolean {
  if (value === undefined || value === false) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (
    typeof value === "object" &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.keys(value).length > 0;
  }
  return true;
}

function rejectViewOptions(options: MountOptions): void {
  const record = options as unknown as Record<string, unknown>;
  const refused = VIEW_REFUSED.filter((k) => optionGiven(record[k]));
  if (refused.length > 0) {
    throw new Error(
      `mount: this AppShape is already mounted, so a second mount is another view of the same app. ${refused.join(", ")} cannot be given per view — it configures the app itself, which is already running. Mount a \`createApp()\` instance for an independent one.`,
    );
  }
  const ignored = VIEW_IGNORED.filter((k) => optionGiven(record[k]));
  if (ignored.length > 0) {
    console.warn(
      `kumiki: this AppShape is already mounted, so ${ignored.join(", ")} was ignored — the mount that started the app owns it. Mount a \`createApp()\` instance to give this host its own.`,
    );
  }
}

/**
 * The mount of an app with a slot whose initial value threw: each throw is reported at its slot,
 * as a first paint's render panic is, and the built-in panic display for the first takes the app's
 * place. Nothing else runs.
 */
function mountUnstartable(
  target: HTMLElement,
  unbuilt: readonly [string, SlotMeta][],
  options: MountOptions,
): MountHandle {
  const logger = options.episodeLogger;
  for (const [name, meta] of unbuilt) {
    const location = slotLocation(name);
    reportPanic(location, meta.thrown);
    fromLogger(() => logger?.recordPanic({ ...panicInfo(meta.thrown, "slot"), location }));
  }
  const [first] = unbuilt;
  const display = renderPanicFallback(first?.[1].thrown, first && slotLocation(first[0]));
  if (options.hydrate || options.served) target.replaceChildren(display);
  else target.appendChild(display);
  let disposed = false;
  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      target.replaceChildren();
    },
    episodes: () => logger?.list() ?? [],
  };
}

export function mountCore(
  app: AppShape,
  target: HTMLElement,
  options: MountOptions = {},
): MountHandle {
  const running = mountedShapes.get(app);
  if (running) {
    rejectViewOptions(options);
    return running.attach(target, options.served === true);
  }
  // Checked before anything starts, so a mount refused here leaves nothing to stop.
  const bootstrap = options.hydrate ? options.bootstrapEpisode : undefined;
  if (options.hydrate && !bootstrap) {
    throw new Error(
      "mountCore: `hydrate: true` requires `bootstrapEpisode`. Fall back to a `mount` given `served: true` if the snapshot is missing or version-mismatched.",
    );
  }
  // A slot whose initial value threw has no value to start from, so the app does not start, unless
  // the server's snapshot holds one to start it from instead.
  const snapshot = options.ssrSnapshot;
  const unbuilt = Object.entries(app.slots).filter(
    ([name, meta]) => "thrown" in meta && !(snapshot && Object.hasOwn(snapshot, name)),
  );
  if (unbuilt.length > 0) return mountUnstartable(target, unbuilt, options);
  const episode: EpisodeLogger | null = options.episodeLogger ?? null;
  const diag = options.onDiagnostic ? makeReconcileDiag(options.onDiagnostic, options) : undefined;
  if (!app.live) {
    app.live = {};
    seedSlotDefaults(app.live, app.slots);
  }
  if (options.ssrSnapshot) {
    for (const [k, v] of Object.entries(options.ssrSnapshot)) {
      // Defined, not assigned: assigned, an entry named `__proto__` reaches the inherited setter.
      if (Object.hasOwn(app.slots, k)) {
        Object.defineProperty(app.live, k, {
          value: v,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    }
  }
  if (!("route" in app.live)) {
    app.live.route = emptyRoute();
  }
  useStyleRoot(options.styleRoot ?? document, options.styleHost ?? null);
  ensureMotionStyles(app);
  const slotValues = app.live;

  const tiles = options.tiles ?? {};
  const tilePatchers = options.tilePatchers ?? {};

  const routing = options.routing;
  const router: Router | null = routing
    ? routing.createRouter(options.router, options.initialPath)
    : null;

  applyAppMeta(app);
  const providers = withAnalyticsDefault(app, options.providers);
  const caps = makeCapabilityRegistry(app.caps, providers);
  const dispatcher = makeEffectDispatcher(
    app,
    caps,
    (effect, outcome, value, key, token) => {
      handleEffectResult(effect, outcome, value, key, token);
    },
    handleRefusedEmit,
    handleLaunchThrow,
    episode ? (effect, input) => episode.recordEffectStart(effect, input) : undefined,
    episode ? (targetId) => episode.recordEffectCancel(targetId) : undefined,
    episode ? (token, name) => episode.cancelPendingEffect(token, name) : undefined,
  );

  type MountView = {
    target: HTMLElement;
    /** The target holds served markup, which the first render replaces. */
    served: boolean;
    root: HTMLElement | null;
    tree: TileNode | null;
    map: TileElementMap;
    theme: string | null;
  };
  /** What one pass produced: the tree it painted, and what it freshly built. */
  type PassResult = { tree: TileNode | null; touched: string[] };
  const newView = (into: HTMLElement, served: boolean): MountView => ({
    target: into,
    served,
    root: null,
    tree: null,
    map: new WeakMap(),
    theme: null,
  });
  const ownView = newView(target, options.hydrate === true || options.served === true);
  const views: MountView[] = [ownView];
  const boundaryPanics: RenderPanicSink = (e, site) =>
    recordRenderPanic(episode, e, site, true).episodeId;
  const attach = (into: HTMLElement, served: boolean): MountHandle => {
    const view = newView(into, served);
    views.push(view);
    registerAppRoot(into, app);
    withRenderingApp(app, boundaryPanics, () => {
      withRenderingView(view.target, () => renderPass(view));
    });
    return { dispose: () => disposeView(view), episodes: () => episode?.list() ?? [] };
  };
  let lastRenderTouched: string[] = [];
  let disposed = false;
  const namedTimers = new Map<string, ReturnType<typeof setInterval>>();
  const anonTimers: ReturnType<typeof setInterval>[] = [];
  /** The user tiles whose `tile.mount` has fired and whose `tile.unmount` has not since. */
  const announcedTiles = new Set<string>();
  /** The user tiles the newest render put on screen. */
  let onScreenTiles = new Set<string>();
  /**
   * The user tiles a render owes an event and has yet to fire it for. A render a reducer starts
   * leaves them to the render that owes them, so the reducers on one event all run before those of
   * any tile that render still owes.
   */
  const pendingTiles = new Set<string>();
  let inRouteErrorHandlers = false;
  const render = (panics = boundaryPanics): void => {
    if (disposed || inRouteErrorHandlers) return;
    withRenderingApp(app, panics, () => {
      const touched: string[] = [];
      let tree: TileNode | null = null;
      for (let i = 0; i < views.length; i++) {
        const view = views[i]!;
        const pass = withRenderingView(view.target, () => renderPass(view));
        if (i === 0) tree = pass.tree;
        touched.push(...pass.touched);
      }
      lastRenderTouched = touched;
      syncMountedTiles(tree);
    });
    // Once more without them, so no message still names a value no control shows.
    if (forgetMovedRefusals(app)) render(panics);
  };
  const placeRoot = (view: MountView, dom: HTMLElement): void => {
    if (view.root) view.target.replaceChild(dom, view.root);
    else if (view.served && view.target.firstChild) view.target.replaceChildren(dom);
    else view.target.appendChild(dom);
  };
  const renderPass = (view: MountView): PassResult => {
    const target = view.target;
    const focus = snapshotFocus(target);
    maybeReapplyTheme(app);
    const theme = resolvedThemeName(app) ?? null;
    const themeChanged = theme !== view.theme;
    const repaint = themeChanged && view.tree !== null;
    view.theme = theme;
    setSettling(repaint);
    if (repaint) forgetRefusedBindsWithin(app, target);
    let newMap: TileElementMap = new WeakMap();
    let tileCtx = makeMappingTileCtx(tiles, newMap);
    let dom: HTMLElement | null = null;
    let renderedTree: TileNode | null = null;
    let touched: string[] = [];
    let panicked = false;
    const fullRender = (tree: TileNode): HTMLElement => {
      newMap = new WeakMap();
      tileCtx = makeMappingTileCtx(tiles, newMap);
      return tileCtx.render(tree);
    };
    try {
      renderedTree = pickRootTile(app, slotValues);
      if (view.tree && view.root && !themeChanged) {
        try {
          const rec = reconcileTree({
            oldNode: view.tree,
            oldEl: view.root,
            oldMap: view.map,
            newNode: renderedTree,
            newMap,
            ctx: tileCtx,
            patchers: tilePatchers,
            diag,
          });
          dom = rec.el;
          touched = rec.touched;
        } catch (reconcileErr) {
          reportPanic("reconcile", reconcileErr);
          recordRenderPanic(episode, reconcileErr, "reconcile");
          dom = fullRender(renderedTree);
          target.replaceChild(dom, view.root);
        }
      } else {
        dom = tileCtx.render(renderedTree);
        placeRoot(view, dom);
      }
    } catch (e) {
      reportPanic("render", e);
      if (!fireRouteError(recordRenderPanic(episode, e, "render"))) {
        dom = renderPanicFallback(e);
        panicked = true;
      } else {
        try {
          renderedTree = pickRootTile(app, slotValues);
          dom = fullRender(renderedTree);
        } catch (e2) {
          reportPanic("render", e2);
          recordRenderPanic(episode, e2, "render");
          renderedTree = null;
          dom = renderPanicFallback(e2);
          panicked = true;
        }
      }
      placeRoot(view, dom);
    }
    setSettling(false);
    view.root = dom;
    view.tree = panicked ? null : renderedTree;
    view.map = newMap;
    if (focus) restoreFocus(focus, target);
    return { tree: renderedTree, touched };
  };

  /**
   * Fire `tile.mount` for each user tile on screen that has not had it, in tree order, then
   * `tile.unmount` for each that had it and has left, in the previous render's tree order. A
   * reducer these run renders at once, and that render fires what its changes owe in turn. Each
   * event here fires only while the newest render still owes it.
   */
  function syncMountedTiles(tree: TileNode | null): void {
    const onScreen = tree ? collectMountedTiles(tree) : new Set<string>();
    const before = onScreenTiles;
    onScreenTiles = onScreen;
    const owed: Array<[mount: boolean, tile: string]> = [];
    for (const tile of onScreen) {
      if (!announcedTiles.has(tile) && !pendingTiles.has(tile)) owed.push([true, tile]);
    }
    // A tile that had it and is not still owed was on screen in the previous render.
    for (const tile of before) {
      if (announcedTiles.has(tile) && !onScreen.has(tile) && !pendingTiles.has(tile)) {
        owed.push([false, tile]);
      }
    }
    for (const [, tile] of owed) pendingTiles.add(tile);
    const stopping = !tileChainStopped && tileEventChain.length >= MAX_TILE_EVENT_RENDERS;
    if (stopping) tileChainStopped = true;
    // Each runs whatever the ones before it threw: they are owed in this render or never.
    const failed: unknown[] = [];
    for (const [mount, tile] of owed) {
      pendingTiles.delete(tile);
      // A reducer before it may have rendered the tile away, or back.
      if (onScreenTiles.has(tile) !== mount) continue;
      if (mount) announcedTiles.add(tile);
      else announcedTiles.delete(tile);
      const event = `tile.${mount ? "mount" : "unmount"}(${JSON.stringify(tile)})`;
      if (stopping) reportStoppedTileEvent(event);
      else if (!tileChainStopped) collectThrows(failed, () => fireLifecycle(event));
    }
    rethrowCollected("tile.mount and tile.unmount reducers threw", failed);
  }

  /**
   * The `tile.mount` and `tile.unmount` events whose reducers are running, outermost first. Each
   * reducer renders at once, and that render fires its own events inside it, so the length is how
   * many renders in a row those reducers have started.
   */
  const tileEventChain: string[] = [];
  /**
   * Set by the render that would make the chain longer than the limit, and cleared once the chain
   * has unwound. Meanwhile the reducers already running finish, but their renders run no `tile.*`
   * reducer, so an event with several reducers cannot start a fresh chain from each.
   */
  let tileChainStopped = false;

  const lifecycleReducers = (name: string): ReducerSpec[] =>
    app.reducers.filter((r) => r.event.kind === "lifecycle" && r.event.name === name);

  function reportStoppedTileEvent(name: string): void {
    if (lifecycleReducers(name).length === 0) return;
    const chain = [...tileEventChain, name].map(shownTileEvent).join(" -> ");
    console.error(
      `[kumiki] tile.mount and tile.unmount reducers would start more than ${MAX_TILE_EVENT_RENDERS} renders in a row: ${chain} — stopped, ${shownTileEvent(name)} not run`,
    );
  }

  function fireLifecycle(name: string, payload: Record<string, unknown> = {}): void {
    const reducers = lifecycleReducers(name);
    if (reducers.length === 0) return;
    const tileEvent = name.startsWith("tile.");
    if (tileEvent) tileEventChain.push(name);
    const failed: unknown[] = [];
    try {
      for (const r of reducers) collectThrows(failed, () => applyReducer(r, payload));
    } finally {
      if (tileEvent) {
        tileEventChain.pop();
        if (tileEventChain.length === 0) tileChainStopped = false;
      }
    }
    rethrowCollected(`${name} reducers threw`, failed);
  }

  // `leave` walks the chain innermost first: a route is left in the reverse of its entry order.
  function routeReducers(
    kind: "enter" | "leave" | "error",
    route: ParsedRoute,
  ): { reducer: ReducerSpec; pattern: string }[] {
    const chain = routeChain(route);
    if (kind === "leave") chain.reverse();
    const out: { reducer: ReducerSpec; pattern: string }[] = [];
    for (const pattern of chain) {
      const name = `route.${kind}(${JSON.stringify(pattern)})`;
      for (const reducer of app.reducers) {
        if (reducer.event.kind === "lifecycle" && reducer.event.name === name) {
          out.push({ reducer, pattern });
        }
      }
    }
    return out;
  }

  // `current` turns false once a navigation one of these reducers emitted has superseded the move,
  // so the rest of the chain does not run against a route the app has already left. Until then
  // each runs whatever the ones before it threw, as the reducers on any lifecycle event do.
  // For `leave`, `move` is the move leaving `route`: what the reducers emit is dispatched for it,
  // so a dialog one of them opens can hold it.
  function fireRouteEvent(
    kind: "enter" | "leave",
    route: ParsedRoute,
    current: () => boolean,
    move?: object,
  ): void {
    const failed: unknown[] = [];
    for (const { reducer } of routeReducers(kind, route)) {
      if (!current()) break;
      collectThrows(failed, () => applyReducer(reducer, { $route: route }, undefined, move));
    }
    rethrowCollected(`route.${kind} reducers threw`, failed);
  }

  function fireRouteError({ rec, episodeId }: RenderPanic): boolean {
    if (!app.routes || app.routes.length === 0) return false;
    const cur = slotValues.route as ParsedRoute | undefined;
    if (!cur?.pattern) return false;
    const handlers = routeReducers("error", cur);
    if (handlers.length === 0) return false;
    const info = userPanicInfo(rec, rec.location ?? "render", episodeId);
    inRouteErrorHandlers = true;
    try {
      for (const { reducer, pattern } of handlers) {
        // A throw past its body, such as the dispatch of what it emitted, is reported as a panic
        // in its body is, and the next one still runs.
        const ownFailure = (e: unknown): void =>
          handleLivePanic(`reducer "${reducer.name}"`, e, reducer.name);
        try {
          applyReducer(reducer, { $event: { ...info, pattern }, $route: cur }, ownFailure);
        } catch (e) {
          ownFailure(e);
        }
      }
    } finally {
      inRouteErrorHandlers = false;
    }
    return true;
  }

  let inPanicHandler = false;

  // The move whose leave guard is dispatching what it emitted, while one is. A reducer a dispatch
  // sets off dispatches its own emits for no move, so a `confirm` modal, which opens inside the
  // dispatch of its emit, can hold a move only when one of that move's guards emitted it.
  let emittingFor: object | undefined;

  function handleLivePanic(
    location: string,
    e: unknown,
    reducer?: string,
    envReads?: readonly EnvRead[],
  ): void {
    reportPanic(location, e);
    fireAppError(panicInfo(e, "reducer"), location, {
      ...(reducer !== undefined ? { name: reducer } : {}),
      ...(envReads !== undefined && envReads.length > 0 ? { envReads } : {}),
    });
  }

  function fireAppError(
    rec: PanicRecord,
    location: string,
    extra: { name?: string; envReads?: readonly EnvRead[] } = {},
    token?: string,
  ): void {
    // Read through `fromLogger`, as a boundary records, so a logger that throws costs the
    // episode id and not the report.
    const episodeId = fromLogger(() => episode?.recordPanic({ ...rec, location, ...extra }, token));
    if (inPanicHandler) return;
    const handlers = app.reducers.filter(
      (h) => h.event.kind === "lifecycle" && h.event.name === "app.error",
    );
    if (handlers.length === 0) return;
    const info = userPanicInfo(rec, location, episodeId ?? fromLogger(() => episode?.currentId()));
    inPanicHandler = true;
    try {
      for (const h of handlers) {
        // A throw past an `app.error` reducer's body, such as the dispatch of what it emitted,
        // is reported as a panic in its body is: not to `app.error` again, and the other
        // handlers and whatever reported this failure carry on.
        const ownFailure = (e: unknown): void => handleLivePanic(`reducer "${h.name}"`, e, h.name);
        try {
          applyReducer(h, { $event: info }, ownFailure);
        } catch (e) {
          ownFailure(e);
        }
      }
    } finally {
      inPanicHandler = false;
    }
  }

  function handleRefusedEmit(effect: string, why: EmitRefusal, token?: string): void {
    const rec = reportRefusedEmit(effect, why);
    fireAppError(rec, rec.location, {}, token);
  }

  // `token` routes the panic step to the episode still waiting on this request; once its result's
  // scope has closed, that episode has committed and the panic names no episode.
  function handleLaunchThrow(effect: string, e: unknown, token?: string): void {
    const location = `effect "${effect}"`;
    reportPanic(location, e);
    fireAppError(panicInfo(e, "effect"), location, {}, token);
  }

  // No reducer body emits an `app.init` entry, so the mount reads its key, and reports here what
  // computing its arguments threw as the app object was built. Either throw is the program's
  // failure rather than the mount's, so the mount carries on.
  function dispatchInitEntry(entry: InitEntry): void {
    let keyed: EmitSpec;
    try {
      keyed = withPolicyKey(own(app.effects, entry.effect), initEmitOf(entry));
    } catch (e) {
      handleLaunchThrow(entry.effect, e);
      return;
    }
    dispatcher.dispatch(keyed);
  }

  function triggerOfReducer(r: ReducerSpec): { kind: string; target: string } {
    if (r.event.kind === "ui") {
      return { kind: `ui.${r.event.ev}`, target: r.selector?.tile ?? r.name };
    }
    if (r.event.kind === "effect") {
      return { kind: `effect.${r.event.outcome}`, target: r.event.effect };
    }
    if (r.event.kind === "timer") {
      return { kind: "timer", target: r.event.name ?? "anonymous" };
    }
    return { kind: "lifecycle", target: r.event.name };
  }

  /**
   * Run `r` on `payload` inside an episode, opening one when none is open. A panic inside the
   * body is reported by {@link applyReducerBody}. `escaped`, when given, takes each throw past
   * the body in turn, while that episode is still open, and then what closing it threw. Without
   * it they go on to the caller: the one throw, or an `AggregateError` holding each when several
   * did (see `rethrowCollected`). What the logger threw opening the episode comes first, and the
   * body runs regardless.
   */
  function applyReducer(
    r: ReducerSpec,
    payload: Record<string, unknown>,
    escaped?: (e: unknown) => void,
    move?: object,
  ): void {
    if (disposed) return;
    const thrown: unknown[] = [];
    let opened = false;
    if (episode && !episode.hasOpenEpisode()) {
      const t = triggerOfReducer(r);
      collectThrows(thrown, () => {
        episode.beginTrigger({ kind: t.kind, target: t.target, payload });
      });
      // A logger can throw after it opened the episode, which this run then still closes.
      opened = episode.hasOpenEpisode();
    }
    const failed: unknown[] = [];
    const handOn = (e: unknown): void => {
      if (escaped) escaped(e);
      else failed.push(e);
    };
    try {
      try {
        thrown.push(...applyReducerBody(r, payload, move));
      } catch (e) {
        thrown.push(e);
      }
      for (const e of thrown) handOn(e);
    } finally {
      if (opened) {
        try {
          episode?.endTrigger();
        } catch (e) {
          handOn(e);
        }
      }
    }
    rethrowCollected(`throws after reducer "${r.name}"`, failed);
  }

  /**
   * {@link applyReducer}'s body, minus the episode bracket it runs inside. Once the batch has
   * committed, each step after it runs whatever the ones before it threw, so a batch is never left
   * half-applied. What the steps threw is handed back, in order.
   */
  function applyReducerBody(
    r: ReducerSpec,
    payload: Record<string, unknown>,
    move?: object,
  ): unknown[] {
    const outcome = withEnvRecord(() => r.apply(slotValues, payload));
    const envReads = outcome.env.reads;
    if (!outcome.ok) {
      handleLivePanic(`reducer "${r.name}"`, outcome.error, r.name, envReads);
      return [];
    }
    const result = outcome.value;
    const { diffs, dirty, rejected } = computeSlotDiffs(slotValues, result, app.slots);
    if (rejected.length > 0) {
      reportRejectedBatch(r.name, rejected);
      episode?.recordReducer(r.name, [], [], envReads);
      return [];
    }
    const failed: unknown[] = [];
    const step = (run: () => void): void => collectThrows(failed, run);
    step(() =>
      episode?.recordReducer(
        r.name,
        diffs,
        result.emits.map((e) => e.effect),
        envReads,
      ),
    );
    const outer = emittingFor;
    emittingFor = move;
    try {
      for (const emit of result.emits) {
        step(() => dispatcher.dispatch(emit));
      }
    } finally {
      emittingFor = outer;
    }
    for (const name of result.stopTimers ?? []) {
      const h = namedTimers.get(name);
      if (h !== undefined) {
        clearInterval(h);
        namedTimers.delete(name);
      }
    }
    step(() => render());
    if (dirty.length > 0) {
      step(() => episode?.recordSignalUpdate(dirty, Array.from(new Set(lastRenderTouched))));
    }
    return failed;
  }

  function handleEffectResult(
    effect: string,
    outcome: "ok" | "err",
    value: unknown,
    key: unknown,
    token = "",
  ): void {
    let exitScope: (() => void) | undefined;
    try {
      exitScope = episode?.recordEffectEnd(token, effect, outcome, value);
    } catch (e) {
      // No reducer runs on a result the log could not take, as after any throw past a launch. The
      // claim is released only after the report, so the `panic` step lands on the episode that
      // claimed the request before that episode can commit. What the release throws propagates to
      // the dispatcher, which reports it as it does a throw while the result's scope closes.
      try {
        handleLaunchThrow(effect, e, token);
      } finally {
        episode?.cancelPendingEffect(token, effect);
      }
      return;
    }
    // What throws past a reducer's body here, such as the dispatch of what it emitted or the
    // episode logger recording its render or closing its episode, is not another result: the
    // request already has its one. Each such throw is an error of the app, reported as a reducer
    // panic is. `applyReducer` hands every one of them to `escaped`, which cannot throw, so the
    // effect's other reducers still run after it.
    const location = `effect "${effect}"`;
    const escaped = (e: unknown): void => {
      reportPanic(location, e);
      fireAppError(panicInfo(e, "effect"), location);
    };
    let matched = 0;
    try {
      for (const r of app.reducers) {
        if (r.event.kind === "effect" && r.event.effect === effect && r.event.outcome === outcome) {
          applyReducer(r, { $1: value, $2: key }, escaped);
          matched++;
        }
      }
      if (outcome === "err" && app.http) {
        const status = readStatus(value);
        if (status !== null) {
          const name =
            status === 401
              ? app.http.on401
              : status === 403
                ? app.http.on403
                : status >= 500
                  ? app.http.on5xx
                  : undefined;
          if (name) {
            const r = app.reducers.find((r) => r.name === name);
            if (r) {
              applyReducer(r, { $1: value, $2: key }, escaped);
              matched++;
            }
          }
        }
      }
      if (outcome === "err" && matched === 0) reportUnhandledEffectError(effect, value);
    } finally {
      exitScope?.();
    }
  }

  installLogEffect(app.effects);
  const navigation = createNavigation({
    app,
    slots: slotValues,
    routing,
    router,
    root: target,
    fireRouteEvent,
    render,
  });
  const nav: NavContext = { navigate: navigation.navigate, back: navigation.back };
  routing?.installNavEffects(app, nav);
  for (const installer of options.builtins ?? []) installer(app, nav);

  applyInitialTheme(app);

  const seams = app as MountedApp & { _holdLeave?: HoldLeave; _closeOnDispose?: CloseOnDispose };
  seams._rerender = render;
  seams._dispatch = (reducerName, el) => {
    const r = app.reducers.find((x) => x.name === reducerName);
    if (!r) return;
    const wantId = r.selector?.id;
    if (wantId != null && el.id !== wantId) return;
    applyReducer(r, { $el: el, $event: el });
  };
  seams._prefetch = (reducerName, args, to) => {
    const r = app.reducers.find((x) => x.name === reducerName);
    if (!r) return;
    const syntheticRoute: ParsedRoute = {
      path: to,
      pattern: to,
      params: args,
      query: {},
      hash: NONE,
    };
    applyReducer(r, { $route: syntheticRoute });
  };
  seams._setSlot = (name, value, at, from) => {
    // Own keys only: a name the prototype answers (`toString`, `__proto__`) is no slot either.
    if (name !== "route" && !Object.hasOwn(app.slots, name)) {
      const declared = [...Object.keys(app.slots), "route"].join(", ");
      console.warn(
        `kumiki: the app declares no slot named "${name}", so the write to it was refused (its slots: ${declared}).`,
      );
      return false;
    }
    const meta = app.slots[name];
    if (!slotAccepts(meta, value, at)) return false;
    const before = slotValues[name];
    slotValues[name] = value;
    // The write lands and renders even when a hook the journal hands the episode to throws.
    try {
      if (from) {
        const { volatile } = meta ?? {};
        episode?.recordBind({ ...from, slot: name, path: at, before, after: value, volatile });
      }
    } finally {
      render();
    }
    return true;
  };
  seams._navigate = (path, replace) => navigation.navigate(path, !!replace);
  seams._holdLeave = (close) => navigation.holdLeave(close, emittingFor);
  const openDialogs = new Set<() => void>();
  seams._closeOnDispose = (close) => {
    openDialogs.add(close);
    return () => openDialogs.delete(close);
  };
  seams._submitHeldBy = submitHeldBy;

  let lifecycleUnsubs: Array<() => void> = [];
  // What threw resolving the route the app opens on, until it is reported.
  let unresolved: StartFailure | undefined;
  try {
    registerAppRoot(target, app);
    unresolved = navigation.start();
    let lastPanics: RenderPanicSink | undefined;
    if (bootstrap) {
      episode?.ingestBootstrap(bootstrap);
      // No episode is open around the render that ends the mount. A fallback it rebuilds over the
      // served one names the bootstrap, which already holds that panic's step, so it records none.
      lastPanics = () => bootstrap.id;
    } else {
      for (const emit of app.init) dispatchInitEntry(emit);
    }
    fireLifecycle("app.start");
    lifecycleUnsubs = installLifecycleListeners(app, fireLifecycle);
    for (const r of app.reducers) {
      if (r.event.kind === "timer") {
        const handle = setInterval(() => applyReducer(r, {}), r.event.intervalMs);
        if (r.event.name !== undefined) namedTimers.set(r.event.name, handle);
        else anonTimers.push(handle);
      }
    }
    if (app.routes && app.routes.length > 0) {
      const initial = slotValues.route as ParsedRoute;
      fireRouteEvent("enter", initial, () => slotValues.route === initial);
    }
    render(lastPanics);
    // Reported once the app has rendered its `/404` page, outside any dispatch: an `app.error`
    // reducer told about it can move the app on from there.
    if (unresolved) {
      const { location, thrown } = unresolved;
      unresolved = undefined;
      reportPanic(location, thrown);
      fireAppError(panicInfo(thrown, "route"), location);
    }
  } catch (e) {
    // A mount that throws before then never reaches the page, and no reducer runs on an app it
    // disposes, so what threw resolving the route is only logged.
    if (unresolved) {
      const { location, thrown } = unresolved;
      collectThrows([], () => reportPanic(location, thrown));
    }
    // No handle reaches the caller, so the app must not outlive this throw. A throw stopping it is
    // only reported, so what reaches the caller is still the mount's own.
    const stopping: unknown[] = [];
    collectThrows(stopping, () => disposeView(ownView));
    for (const thrown of stopping) {
      collectThrows([], () => reportPanic("disposing the app its mount threw on", thrown));
    }
    throw e;
  }
  mountedShapes.set(app, { attach });
  function disposeView(view: MountView): void {
    const at = views.indexOf(view);
    if (at === -1) return;
    views.splice(at, 1);
    // Each step runs whatever an earlier one threw, so one throw leaves nothing else running.
    const failed: unknown[] = [];
    const step = (run: () => void): void => collectThrows(failed, run);
    step(() => view.target.replaceChildren());
    step(() => unregisterAppRoot(view.target, app));
    if (views.length === 0) {
      disposed = true;
      mountedShapes.delete(app);
      step(() => {
        for (const h of anonTimers) clearInterval(h);
        for (const h of namedTimers.values()) clearInterval(h);
        namedTimers.clear();
      });
      // A dialog left open would outlive the app, and answering it would still dispatch.
      for (const close of openDialogs) step(close);
      step(() => navigation.dispose());
      for (const unsub of lifecycleUnsubs) step(unsub);
      step(() => dispatcher.dispose());
    }
    rethrowCollected("throws disposing the app", failed);
  }
  return {
    dispose: () => disposeView(ownView),
    episodes: () => episode?.list() ?? [],
  };
}
