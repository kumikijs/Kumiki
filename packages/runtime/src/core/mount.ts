import type { Episode, EpisodeLogger, PanicReport } from "../episode.ts";
import type { StartFailure } from "../navigation.ts";
import { ensureBaseSheet } from "./base-sheet.ts";
import {
  forgetMovedRefusals,
  forgetRefusedBindsWithin,
  overwriteRefused,
  submitHeldBy,
  type WrittenPlace,
} from "./binding.ts";
import { collectThrows, rethrowCollected } from "./collect-throws.ts";
import { withEnvRecord } from "./env.ts";
import { slotLocation } from "./initial.ts";
import {
  type PanicRecord,
  panicInfo,
  renderPanicFallback,
  reportPanic,
  userPanicInfo,
} from "./panic.ts";
import { reconcileTree } from "./reconcile.ts";
import { makeReconcileDiag, quietSink } from "./reconcile-diag.ts";
import {
  fromLogger,
  holdsCaughtPanic,
  type RenderPanicSink,
  recordRenderPanic,
  registerAppRoot,
  unregisterAppRoot,
  withRenderingApp,
  withRenderingView,
} from "./rendering.ts";
import { emptyRoute, pickRootTile } from "./route.ts";
import {
  commitSlots,
  refusedWrites,
  type SlotMeta,
  slotWriteAccepted,
  volatileAtPanic,
  volatileValues,
} from "./slot-write.ts";
import { closeStyles, enterTree, leaveTree, openStyles, type Tree, treeOf } from "./style-root.ts";
import { resolvedThemeName } from "./theme.ts";
import { makeMappingTileCtx, type TileElementMap } from "./tile-ctx.ts";
import {
  type AppShape,
  type AppView,
  type CloseOnDispose,
  type CoreMountOptions,
  type Fields,
  type HoldLeave,
  type MountedApp,
  type MountHandle,
  type MountOptions,
  type NavContext,
  type ParsedRoute,
  type PassFocus,
  putSlot,
  type ReducerSpec,
  seedSlotDefaults,
  type TileNode,
} from "./types.ts";

/** As many times in a row as one render may draw the page: the redirect limit. */
const MAX_PAINTS_IN_A_ROW = 20;

const mountedShapes = new WeakMap<
  AppShape,
  { attach: (target: HTMLElement, served: boolean) => MountHandle }
>();

const VIEW_REFUSED = [
  "hydrate",
  "ssrSnapshot",
  "bootstrapEpisode",
  "enteredEpisodes",
  "styleRoot",
  "styleHost",
  "nonce",
] as const;

const VIEW_IGNORED = [
  "providers",
  "router",
  "initialPath",
  "episodeLogger",
  "onDiagnostic",
  "onCaughtPanic",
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

const given = (options: MountOptions, names: ReadonlyArray<keyof MountOptions>): string[] =>
  names.filter((name) => optionGiven(options[name]));

/** Whether `options` say how the app itself runs, which only the mount that starts it can. */
export const configuresApp = (options: MountOptions): boolean =>
  given(options, [...VIEW_REFUSED, ...VIEW_IGNORED]).length > 0;

function rejectViewOptions(options: MountOptions): void {
  const refused = given(options, VIEW_REFUSED);
  if (refused.length > 0) {
    throw new Error(
      `mount: this AppShape is already mounted, so a second mount is another view of the same app. ${refused.join(", ")} cannot be given per view — it configures the app itself, which is already running. Mount a \`createApp()\` instance for an independent one.`,
    );
  }
  const ignored = given(options, VIEW_IGNORED);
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

/** The reducer a server's `route.enter` episode ran: the one its first step names, as it ran or panicked. */
const enteredBy = ({ steps: [step] }: Episode): string | undefined =>
  step?.kind === "reducer" || step?.kind === "panic" ? step.name : undefined;

export function mountCore(
  app: AppShape,
  target: HTMLElement,
  options: CoreMountOptions = {},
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
  // the server's snapshot holds one to start it from instead. A volatile slot takes no entry: a
  // server whose version does not declare it volatile may still have written one.
  const snapshot = options.ssrSnapshot;
  const unbuilt = Object.entries(app.slots).filter(
    ([name, meta]) =>
      "thrown" in meta && !(snapshot && !meta.volatile && Object.hasOwn(snapshot, name)),
  );
  if (unbuilt.length > 0) return mountUnstartable(target, unbuilt, options);
  const episode: EpisodeLogger | null = options.episodeLogger ?? null;
  const onDiagnostic = options.onDiagnostic ? quietSink(options.onDiagnostic) : undefined;
  const diag = onDiagnostic ? makeReconcileDiag(onDiagnostic, options) : undefined;
  if (!app.live) {
    app.live = {};
    seedSlotDefaults(app.live, app.slots);
  }
  if (snapshot) {
    for (const [k, v] of Object.entries(snapshot)) {
      if (Object.hasOwn(app.slots, k) && !app.slots[k]?.volatile) putSlot(app.live, k, v);
    }
  }
  if (!("route" in app.live)) {
    app.live.route = emptyRoute();
  }
  const { routing, motion, theming } = options;
  (app as MountedApp)._motion = motion;
  const base = options.base ?? app.base;
  (app as MountedApp)._base = base;
  (app as MountedApp)._breakpoints = options.breakpointStyles;
  (app as MountedApp)._applyStateStyles = options.applyStateStyles;
  const slotValues = app.live;

  const tiles = options.tiles ?? {};
  const tilePatchers = options.tilePatchers ?? {};

  options.applyAppMeta?.(app);
  const served = options.hydrate === true || options.served === true;
  const ownTree = options.styleRoot ?? treeOf(target);
  const titlePage = options.titlePages?.(app, served);

  type MountView = AppView & {
    /** Being disposed, which its `app.stop` reducers may lead its host to ask for again. */
    leaving?: boolean;
    /** Where the styles of what is drawn in the target are. */
    styledIn: Tree;
    /** The target holds served markup, which the first render replaces. */
    served: boolean;
    root: HTMLElement | null;
    tree: TileNode | null;
    map: TileElementMap;
    theme: string | null;
    /** Followed from the first pass on. */
    fields?: Fields | undefined;
  };
  /** What one pass produced: the tree it painted, and what it freshly built. */
  type PassResult = {
    tree: TileNode | null;
    touched: string[];
    focus: PassFocus | undefined;
    /** What the pass owes the control its user was put out of, to run once the page is drawn. */
    left: (() => void) | undefined;
  };
  const newView = (into: HTMLElement, served: boolean, styledIn: Tree): MountView => ({
    target: into,
    styledIn,
    served,
    root: null,
    tree: null,
    map: new WeakMap(),
    theme: null,
  });
  const treeFor = (view: MountView): TileNode => {
    const tree = pickRootTile(app, slotValues);
    view.fields ??= options.startFields?.({
      app: app as MountedApp,
      view: view.target,
      elementOf: (node) => view.map.get(node),
    });
    view.fields?.relate(tree);
    return tree;
  };
  const ownView = newView(target, served, ownTree);
  const views: MountView[] = [ownView];
  const tellCaught = (e: unknown, site: string): void => {
    try {
      options.onCaughtPanic?.({ message: panicInfo(e, "tile-render").message, tile: site });
    } catch {
      // A throwing listener must not cost the fallback.
    }
  };
  const boundaryPanics: RenderPanicSink = (e, site) => {
    tellCaught(e, site);
    return recordRenderPanic(episode, e, site, true).episodeId;
  };
  const autoFocus = options.startAutoFocus?.(() => views.every((view) => view.leaving));
  const oweFocus = (passes: readonly PassResult[]): void =>
    autoFocus?.owe(passes.flatMap(({ focus }) => focus ?? []));
  const asRun = autoFocus?.asRun ?? ((body: () => void): void => body());
  const attach = (into: HTMLElement, served: boolean): MountHandle => {
    const view = newView(into, served, treeOf(into));
    const handEntries = served ? options.keepEntries?.(app, into) : undefined;
    views.push(view);
    registerAppRoot(into, app);
    enterTree(styles, view.styledIn);
    theming?.enter(app, into);
    const passes = withRenderingApp(app, boundaryPanics, () => paint([view]));
    oweFocus(passes);
    if (repaintOwed) render();
    autoFocus?.settle();
    for (const { left } of passes) left?.();
    handEntries?.();
    return { dispose: () => disposeView(view), episodes: () => episode?.list() ?? [] };
  };
  let lastRenderTouched: string[] = [];
  const behind = new Set<Element>();
  const writtenByApp = (places: readonly WrittenPlace[]): void => {
    for (const { fields } of views) fields?.written(places);
    overwriteRefused(app, places, behind);
  };
  let disposed = false;
  const namedTimers = new Map<string, ReturnType<typeof setInterval>>();
  const anonTimers: ReturnType<typeof setInterval>[] = [];
  const syncTileEvents = options.trackTileEvents?.(app, fireLifecycle);
  const routeEvents = options.routeEvents?.({
    app,
    slots: slotValues,
    applyReducer,
    reportFailure: reducerFailed,
  });
  let changingPage = false;
  /**
   * Runs `change`, in which the app takes elements off its page, moves them or gives one its focus
   * back. A browser fires `blur`, `focus` and `change` for that at once, inside `change`, as it does
   * when the user leaves a control, and no reducer is to hear of those.
   */
  const asOwnChange = <T>(change: () => T): T => {
    changingPage = true;
    try {
      return change();
    } finally {
      changingPage = false;
    }
  };
  let painting = false;
  /** A render was asked for while one was painting, which had read some of the slots by then. */
  let repaintOwed = false;
  const paint = (painted: readonly MountView[]): PassResult[] => {
    painting = true;
    repaintOwed = false;
    try {
      return asOwnChange(() =>
        painted.map((view) => withRenderingView(view.target, () => renderPass(view))),
      );
    } finally {
      painting = false;
    }
  };
  const render = (panics = boundaryPanics): void => {
    if (disposed || routeEvents?.handlingError()) return;
    if (painting) {
      repaintOwed = true;
      return;
    }
    const lefts: PassResult["left"][] = [];
    for (let paints = 1; ; paints++) {
      withRenderingApp(app, panics, () => {
        const passes = paint(views);
        const tree = passes[0]?.tree ?? null;
        lastRenderTouched = passes.flatMap((pass) => pass.touched);
        lefts.push(...passes.map(({ left }) => left));
        oweFocus(passes);
        titlePage?.(tree);
        syncTileEvents?.(tree);
      });
      behind.clear();
      // Once more without them, so no message still names a value no control shows.
      if (disposed || (!forgetMovedRefusals(app) && !repaintOwed)) break;
      if (paints === MAX_PAINTS_IN_A_ROW) {
        console.error(
          `[kumiki] a slot is written each time the page is drawn, which asks for another render — stopped after ${paints} in a row`,
        );
        break;
      }
    }
    autoFocus?.settle();
    for (const left of lefts) left?.();
  };
  const placeRoot = (view: MountView, dom: HTMLElement): void => {
    if (view.root) view.target.replaceChild(dom, view.root);
    else if (view.served && view.target.firstChild) view.target.replaceChildren(dom);
    else view.target.appendChild(dom);
  };
  const renderPass = (view: MountView): PassResult => {
    const target = view.target;
    const endPass = autoFocus?.beginPass(view, view.served && !view.root);
    const giveFocusBack = options.keepFocus?.(target);
    const before = { tree: view.tree, map: view.map };
    theming?.reapply(app);
    const theme = resolvedThemeName(app) ?? null;
    const themeChanged = theme !== view.theme;
    const repaint = themeChanged && view.tree !== null;
    view.theme = theme;
    motion?.setSettling(repaint);
    if (repaint) forgetRefusedBindsWithin(app, target);
    let newMap: TileElementMap = new WeakMap();
    let tileCtx = makeMappingTileCtx(tiles, newMap, options.onTile);
    let dom: HTMLElement | null = null;
    let renderedTree: TileNode | null = null;
    let touched: string[] = [];
    let panicked = false;
    const fullRender = (tree: TileNode): HTMLElement => {
      newMap = new WeakMap();
      tileCtx = makeMappingTileCtx(tiles, newMap, options.onTile);
      return tileCtx.render(tree);
    };
    try {
      renderedTree = treeFor(view);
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
            reconcileKeyed: options.reconcileKeyed,
            motion,
            diag,
            behind,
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
      const panic = recordRenderPanic(episode, e, "render");
      if (!routeEvents?.fireError(panic)) {
        dom = renderPanicFallback(e);
        panicked = true;
      } else {
        try {
          renderedTree = treeFor(view);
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
    motion?.setSettling(false);
    view.root = dom;
    view.tree = panicked ? null : renderedTree;
    view.map = newMap;
    const left = giveFocusBack?.(before, view);
    const { path } = slotValues.route as ParsedRoute;
    return { tree: renderedTree, touched, focus: endPass?.(path), left };
  };

  function fireLifecycle(name: string, payload: Record<string, unknown> = {}): void {
    const reducers = app.reducers.filter(
      (r) => r.event.kind === "lifecycle" && r.event.name === name,
    );
    const failed: unknown[] = [];
    for (const r of reducers) collectThrows(failed, () => applyReducer(r, payload));
    rethrowCollected(`${name} reducers threw`, failed);
  }

  /** Reports what `r` threw past its body, such as in the dispatch of what it emitted. */
  function reducerFailed(r: ReducerSpec, e: unknown): void {
    handleLivePanic(`reducer "${r.name}"`, e, r.name);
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
    ran: Pick<PanicReport, "envReads" | "volatile"> = {},
  ): void {
    reportPanic(location, e);
    fireAppError(panicInfo(e, "reducer"), location, {
      ...(reducer !== undefined ? { name: reducer } : {}),
      ...ran,
    });
  }

  function fireAppError(
    rec: PanicRecord,
    location: string,
    extra: Pick<PanicReport, "name" | "envReads" | "volatile"> = {},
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
        const ownFailure = (e: unknown): void => reducerFailed(h, e);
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
    asRun(() => runReducer(r, payload, escaped, move));
  }

  function runReducer(
    r: ReducerSpec,
    payload: Record<string, unknown>,
    escaped: ((e: unknown) => void) | undefined,
    move: object | undefined,
  ): void {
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
      handleLivePanic(`reducer "${r.name}"`, outcome.error, r.name, {
        envReads,
        ...(episode ? { volatile: volatileAtPanic(r, payload, slotValues, app.slots) } : {}),
      });
      return [];
    }
    const result = outcome.value;
    const refused = refusedWrites(result, app.slots);
    const volatile = episode ? volatileValues(slotValues, result, app.slots) : undefined;
    if (refused.length > 0) {
      options.reportRejectedBatch?.(r.name, refused, app.slots);
      episode?.recordReducer(r.name, [], [], envReads, volatile, true);
      return [];
    }
    const { diffs, dirty } = commitSlots(slotValues, result.slots, app.slots);
    if (result.written) writtenByApp(result.written);
    const failed: unknown[] = [];
    const step = (run: () => void): void => collectThrows(failed, run);
    step(() =>
      episode?.recordReducer(
        r.name,
        diffs,
        result.emits.map((e) => e.effect),
        envReads,
        volatile,
      ),
    );
    const outer = emittingFor;
    emittingFor = move;
    effects?.announce(result.emits);
    try {
      for (const emit of result.emits) {
        step(() => {
          if (!effects) throw new Error(`"${emit.effect}" was emitted in a build without effects`);
          effects.dispatch(emit);
        });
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
    if (!painting || dirty.length > 0) step(() => render());
    if (dirty.length > 0) {
      step(() => episode?.recordSignalUpdate(dirty, Array.from(new Set(lastRenderTouched))));
    }
    return failed;
  }

  const effects = options.startEffects?.({
    app,
    providers: options.providers,
    episode,
    onDiagnostic,
    applyReducer,
    asRun,
    render: () => render(),
    fireAppError,
  });
  const navigation =
    routing &&
    options.createNavigation?.({
      app,
      slots: slotValues,
      routing,
      router: routing.createRouter(options.router, options.initialPath, base, app.routes),
      root: target,
      fireRouteEvent: routeEvents?.fire,
      render,
    });
  const nav: NavContext = {
    navigate: (path, replace) => navigation?.navigate(path, replace),
    back: () => navigation?.back(),
  };
  routing?.installNavEffects(app, nav);

  const seams = app as MountedApp & { _holdLeave?: HoldLeave; _closeOnDispose?: CloseOnDispose };
  seams._views = views;
  seams._rerender = render;
  seams._running = effects?.isRunning;
  seams._dispatch = (reducerName, el, press, more) => {
    if (changingPage) return false;
    const r = app.reducers.find((x) => x.name === reducerName);
    if (!r) return false;
    const wantId = r.selector?.id;
    if (wantId != null && el.id !== wantId) return false;
    // A tile may run it on another event as well, which has no key.
    const keys = press && r.event.kind === "ui" ? r.event.keys : undefined;
    if (press && keys && !options.takesKey?.(keys, press)) return false;
    applyReducer(r, { $el: el, $event: el, ...more });
    return keys !== undefined;
  };
  seams._prefetch = (reducerName, args, to) => {
    const r = app.reducers.find((x) => x.name === reducerName);
    if (!r) return;
    const syntheticRoute: ParsedRoute = { ...emptyRoute(), path: to, pattern: to, params: args };
    applyReducer(r, { $route: syntheticRoute });
  };
  seams._setSlot = (name, value, at, from) => {
    if (!slotWriteAccepted(app.slots, name, value, at)) return false;
    const meta = app.slots[name];
    const before = slotValues[name];
    slotValues[name] = value;
    const places = [{ slot: name, path: at ?? [] }];
    if (from) overwriteRefused(app, places, behind);
    else writtenByApp(places);
    // The write lands and renders even when a hook the journal hands the episode to throws.
    try {
      if (from) {
        const { volatile } = meta ?? {};
        episode?.recordBind({ ...from, slot: name, path: at, before, after: value, volatile });
      }
    } finally {
      // The page being drawn may write a slot each time it is, as a listener of the host's does.
      if (!painting || !Object.is(before, value)) render();
    }
    return true;
  };
  seams._navigate = (path, replace) => navigation?.navigate(path, !!replace);
  seams._unrouted = !navigation;
  seams._holdLeave = (close) => navigation?.holdLeave(close, emittingFor);
  const closeOnDispose = new Set<() => void>();
  seams._closeOnDispose = (close) => {
    closeOnDispose.add(close);
    return () => closeOnDispose.delete(close);
  };
  seams._submitHeldBy = submitHeldBy;
  for (const installer of options.builtins ?? []) installer(app, nav);

  let stopPageEvents: Array<() => void> = [];
  const listenPage = (): void => {
    stopPageEvents = options.listenPageEvents?.(app, fireLifecycle, effects) ?? [];
  };
  // What threw resolving the route the app opens on, until it is reported.
  let unresolved: StartFailure | undefined;
  let handEntries: (() => void) | undefined;
  const styles = openStyles(target, { ...options, styleRoot: ownTree });
  (app as MountedApp)._styles = styles;
  try {
    registerAppRoot(target, app);
    ensureBaseSheet(styles, target, served);
    motion?.ensureStyles(app);
    theming?.enter(app, target);
    unresolved = navigation?.start();
    if (served) handEntries = options.keepEntries?.(app, target);
    let lastPanics: RenderPanicSink | undefined;
    const entered = (bootstrap && options.enteredEpisodes) ?? [];
    if (bootstrap) {
      for (const ep of [bootstrap, ...entered]) episode?.ingestBootstrap(ep);
      // No episode is open around the render that ends the mount. A fallback it rebuilds over the
      // served one names the bootstrap, which already holds that panic's step, so it records none.
      // One for another panic, as on a route the app has moved to since, does not name it.
      lastPanics = (e, site) => {
        if (!holdsCaughtPanic(bootstrap, e, site)) return boundaryPanics(e, site);
        tellCaught(e, site);
        return bootstrap.id;
      };
      effects?.resume(bootstrap.deferred ?? []);
    } else {
      effects?.init();
    }
    listenPage();
    fireLifecycle("app.start");
    for (const r of app.reducers) {
      if (r.event.kind === "timer") {
        const handle = setInterval(() => applyReducer(r, {}), r.event.intervalMs);
        if (r.event.name !== undefined) namedTimers.set(r.event.name, handle);
        else anonTimers.push(handle);
      }
    }
    // The server entered the route of the URL it was asked for, which is not this page's where a
    // `#` follows it, as no browser sends one.
    const route = slotValues.route as ParsedRoute;
    const asked = bootstrap?.trigger.target ?? "";
    const isEntered =
      !routing || (routing.isAt?.(app.routes, route, asked) ?? routing.href(route) === asked);
    const done = isEntered ? entered : [];
    effects?.resume(done.flatMap((ep) => ep.deferred ?? []));
    const ran = new Set(done.flatMap((ep) => enteredBy(ep) ?? []));
    if (navigation) navigation.enterInitial(ran);
    else if (app.routes && app.routes.length > 0) {
      routeEvents?.fire("enter", route, () => true, { done: ran });
    }
    autoFocus?.endMount();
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
  handEntries?.();
  function disposeView(view: MountView): void {
    if (view.leaving) return;
    view.leaving = true;
    // Each step runs whatever an earlier one threw, so one throw leaves nothing else running.
    const failed: unknown[] = [];
    const step = (run: () => void): void => collectThrows(failed, run);
    const stopping = views.every((v) => v.leaving);
    // First, while the app is whole: the reducers of `app.stop` run here.
    if (stopping) for (const stop of stopPageEvents.splice(0)) step(stop);
    // What they emit can have the host mount the app again, which then goes on in that view.
    if (stopping && views.some((v) => !v.leaving)) step(listenPage);
    views.splice(views.indexOf(view), 1);
    step(() => view.fields?.stop());
    step(() => asOwnChange(() => view.target.replaceChildren()));
    step(() => unregisterAppRoot(view.target, app));
    step(() => theming?.leave(app, view.target, views.length === 0));
    if (!views.some(({ styledIn }) => styledIn === view.styledIn)) {
      step(() => leaveTree(styles, view.styledIn));
    }
    if (views.length === 0) {
      disposed = true;
      mountedShapes.delete(app);
      step(() => {
        for (const h of anonTimers) clearInterval(h);
        for (const h of namedTimers.values()) clearInterval(h);
        namedTimers.clear();
      });
      // A dialog left open would outlive the app, and answering it would still dispatch; a toast's
      // timer would keep the process alive.
      for (const close of closeOnDispose) step(close);
      step(() => navigation?.dispose());
      step(() => effects?.dispose());
      step(() => episode?.endBindRun());
      step(() => titlePage?.(null));
      step(() => closeStyles(styles));
    }
    rethrowCollected("throws disposing the app", failed);
  }
  return {
    dispose: () => disposeView(ownView),
    episodes: () => episode?.list() ?? [],
  };
}
