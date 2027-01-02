import { asDefaults, BASE_CSS, servedPageCss } from "./core/base-sheet.ts";
import { requestsApartBy } from "./core/emit-id.ts";
import { type EnvScopeOutcome, withEnvRecord } from "./core/env.ts";
import { type FreshOks, isFresh, keepFresh } from "./core/fresh.ts";
import { seedInitialValues } from "./core/initial.ts";
import { recordRenderPanic, withRenderingApp } from "./core/rendering.ts";
import { emptyRoute, pickRootTile, unmatchedPattern } from "./core/route.ts";
import { anyRunning, isUnanswered, type Unanswered } from "./core/running.ts";
import { commitSlots, refusedWrites, volatileAtPanic, volatileValues } from "./core/slot-write.ts";
import { currentThemeOf } from "./core/theme.ts";
import { COLOR_SCHEME, hostStyles, themeSheet } from "./core/theme-sheet.ts";
import { own, seedSlotDefaults } from "./core/types.ts";
import { valueEqual } from "./core/value-equal.ts";
import {
  type AppShape,
  type CapabilityProvider,
  type CapabilityRegistry,
  type EffectSpec,
  type EmitSpec,
  emitId,
  type MountedApp,
  type ParsedRoute,
  pageMeta,
  panicInfo,
  type RedirectEntry,
  type ReducerSpec,
  type RoutingImpl,
  reportPanic,
  reportRefusedEmit,
  reportRejectedBatch,
  reportUnhandledEffectError,
  type SsrSnapshot,
  type StyleDecl,
} from "./core.ts";
import { isGatedCap, noErrorFor, reducersReached, resultPayload, runEffect } from "./effects.ts";
import { httpFetch } from "./effects-http.ts";
import {
  createEpisodeLogger,
  type DeferredEmit,
  type Episode,
  type EpisodeLogger,
  type HeldCheck,
  type SkipReason,
  withheldEpisode,
} from "./episode.ts";
import { headTags } from "./head-html.ts";
import { startFrom } from "./host-slots.ts";
import { relateFields } from "./relate-fields.ts";
import { reducersOnRoute } from "./route-events.ts";
import { basePath, isOnePage, outsideBase, pathBelow, resolveTarget } from "./route-target.ts";
import { followRedirects, normalizeLocation, splitPath } from "./router.ts";
import { escapeAttr } from "./ssr-render/html.ts";
import { collectingRules } from "./ssr-render/style.ts";
import { renderTileToString } from "./ssr-render.ts";
import { leftToThePage, needsThePage, requestMethod } from "./standard-effects.ts";
import { textHash } from "./text-hash.ts";
import { SWITCH_CSS } from "./tiles/input/switch.ts";
import { CODE_CSS } from "./tiles/text/code.ts";
import { TABLE_CSS } from "./tiles-collection.ts";
import { SURFACE_CSS, TOOLTIP_CSS } from "./tiles-overlay.ts";
import { STATUS_CSS } from "./tiles-status.ts";
import { volatileTextsOf } from "./volatile-text.ts";

export type RenderToStringOptions = {
  /** The path the request asks for, with the base path it is below. Default: the app's first page. */
  route?: string;
  /** The path the app is served under, as the mount that hydrates the page is given it. */
  base?: string;
  /** A selector of the element the mount that hydrates the page is given as `styleHost`. Default: `body`. */
  styleHost?: string;
  /** The nonce the page's Content-Security-Policy has for the `<style>` in the `html`. */
  nonce?: string;
  routing?: RoutingImpl;
  /**
   * The server a request goes to whose URL names none, such as `"https://example.com"`: a page is
   * at one, and a server render at none.
   */
  origin?: string;
  /** Host capability providers — same shape as `MountOptions.providers`. */
  providers?: Record<string, CapabilityProvider>;
  /** What slots start with in place of their declared defaults, as `MountOptions.slots`. */
  slots?: Readonly<Record<string, unknown>>;
  /**
   * Handed each episode of the render whole, with what each effect was given and answered, for a
   * log the server keeps: `kumiki replay` runs it again. It is not for the page, whose `snapshot`
   * leaves those values out.
   */
  onEpisode?: (episode: Episode) => void;
  /** Test seam — wall-clock by default. */
  now?: () => number;
  /** Test seam — ULID-shape episode ids by default. */
  idGen?: () => string;
};

export type RenderedSnapshot = {
  kumiki: 2;
  route: string;
  slots: SsrSnapshot;
  /** The `app.init` chain, its effects' values {@link Episode.withheld}. */
  bootstrap: Episode;
  /**
   * One for each reducer on the `route.enter` of `route` that ran here, and so not in a page at that
   * URL, {@link Episode.withheld} as `bootstrap` is.
   */
  entered: Episode[];
  renderedAt: number;
};

export type RenderToStringResult = {
  /** What the mount's target holds until the page hydrates: the tiles, and the rules they look by. */
  html: string;
  /**
   * What the page is called: the `title` of the `page` served, or else of `app.meta`. It is the
   * text as it reads, which the host escapes for the `<title>` it writes it into.
   */
  title: string | undefined;
  /**
   * The tags for the `<head>` that say what the page is, as HTML: its `title` among them, and the
   * description, the picture and the address that the `page` served has, or else `app.meta`.
   */
  head: string;
  /** The language and the direction that `app.meta` gives, for the `<html>` of the page. */
  lang: string | undefined;
  dir: "ltr" | "rtl" | "auto" | undefined;
  snapshot: RenderedSnapshot;
  /** The snapshot's `bootstrap`. */
  bootstrapEpisode: Episode;
};

/** Reports what was thrown for `effect` where no reducer takes it, as the live mount does, on the episode that waits for `token`. */
function reportEffectThrow(
  effect: string,
  e: unknown,
  logger: EpisodeLogger,
  token?: string,
): void {
  const location = `effect "${effect}"`;
  reportPanic(location, e);
  logger.recordPanic({ ...panicInfo(e, "effect"), location }, token);
}

/**
 * The app's path that a request for `route` names, held as the client's router holds the URL it is
 * at, so the server lands where the client would.
 */
function requestedPath(app: AppShape, base: string, route: string | undefined): string {
  if (route === undefined) return "/";
  const { pathname, search, hash } = splitPath(normalizeLocation(route));
  const path = pathBelow(base, pathname);
  if (path === null) {
    if (isOnePage(app.routes)) return "/";
    throw outsideBase(base, pathname);
  }
  return path + search + hash;
}

/** What the ids in a served page start with: another app may be served in the same one. */
function servedIds(app: AppShape, { styleHost, base }: RenderToStringOptions): string {
  const routes = app.routes?.map(({ pattern }) => pattern);
  return `kumiki-${textHash(JSON.stringify([styleHost, base, Object.keys(app.slots), routes]))}`;
}

/** Runs `render` with the links of `app` under `base`, whatever a mount of the same app is under. */
function underItsBase<T>(app: AppShape, base: string | undefined, render: () => T): T {
  const rendered = app as MountedApp;
  const mounted = rendered._base;
  rendered._base = base;
  try {
    return render();
  } finally {
    rendered._base = mounted;
  }
}

/**
 * Renders into the app's shared `app.live`, so concurrent renders of one app mix slot values:
 * await each before the next, and read state from the result, not from `app.live`.
 */
export async function renderToString(
  app: AppShape,
  options: RenderToStringOptions = {},
): Promise<RenderToStringResult> {
  const base = options.base ?? app.base;
  const routePath = requestedPath(app, basePath(base), options.route);

  if (!app.live) app.live = {};
  const live = app.live;
  seedInitialValues(live, app.slots);
  startFrom(app, options.slots ?? {});

  // Without the routing module, a path names the pattern it is, as the URL parser writes it.
  const declared = (path: string) =>
    app.routes?.filter((r) => normalizeLocation(r.pattern) === path) ?? [];
  const requested = splitPath(routePath);
  const redirectTo = options.routing
    ? options.routing.findRedirect(app.routes, requested)
    : followRedirects(requested.pathname, (path) => {
        const to = declared(path).find((r): r is RedirectEntry => "redirectTo" in r)?.redirectTo;
        return to === undefined ? null : resolveTarget(to, path);
      });
  // Each step of the chain is resolved against the path it redirects from, and the path it lands
  // on is held as the client's router holds it.
  const servedPath = redirectTo === null ? routePath : normalizeLocation(redirectTo);

  const parsedRoute: ParsedRoute =
    options.routing && app.routes && app.routes.length > 0
      ? options.routing.parseLocation(app.routes, splitPath(servedPath))
      : {
          ...emptyRoute(),
          path: servedPath,
          pattern:
            declared(servedPath)[0]?.pattern ??
            (app.routes?.length ? unmatchedPattern(app.routes) : servedPath),
        };
  live.route = parsedRoute;

  const now = options.now ?? (() => Date.now());
  const loggerOpts: Parameters<typeof createEpisodeLogger>[0] = { now };
  if (options.idGen) loggerOpts.idGen = options.idGen;
  const logger = createEpisodeLogger(loggerOpts);

  const request = requestsFrom(app, options.origin);
  const caps: CapabilityRegistry = {
    has: (cap: string) => app.caps.includes(cap),
    provider: (cap: string) => options.providers?.[cap] ?? request(cap),
  };
  const unanswered = new Set<Unanswered>();
  const pass: ServerPass = {
    app,
    live,
    caps,
    logger,
    leftIds: new Set(),
    once: [],
    fresh: new Map(),
    unanswered,
  };
  const rendered = app as MountedApp;
  const mounted = rendered._running;
  const left: DeferredEmit[] = [];
  const enteredLeft: DeferredEmit[][] = [];

  try {
    rendered._running = (effect, about) => anyRunning(app, unanswered, effect, about);
    logger.beginTrigger({ kind: "ssr.hydrate", target: servedPath });
    const running: Promise<void>[] = [];
    for (const entry of app.init) {
      if ("thrown" in entry) reportEffectThrow(entry.effect, entry.thrown, logger);
      else running.push(...launch(pass, [entry], left));
    }
    // As on a page, where the results of `app.init` come after the route is entered, and a move it
    // makes before.
    const moves = app.init.some(({ effect }) => leavesTheRoute(app, effect));
    for (const { reducer, name } of moves ? [] : reducersOnRoute(app, "enter", parsedRoute)) {
      const payload = { $route: parsedRoute };
      const run = withEnvRecord(() => reducer.apply(live, payload));
      if (run.ok && keptFromThePage(run.value, live, app.slots)) break;
      const emits: DeferredEmit[] = [];
      enteredLeft.push(emits);
      logger.beginTrigger({ kind: "lifecycle", target: name, payload });
      const dirty: string[] = [];
      const followUps = takeRun(reducer, run, payload, pass, dirty);
      running.push(...launch(pass, followUps, emits));
      if (dirty.length > 0) logger.recordSignalUpdate(dirty);
      logger.endTrigger();
      if (followUps.some(({ effect }) => leavesTheRoute(app, effect))) break;
    }
    await Promise.all(running);
    // Before `endTrigger`: the render is the bootstrap chain's last step, so a
    // panic an `error-boundary` catches in it lands on that episode.
    const { html, meta } = withRenderingApp(
      app,
      (e, site) => recordRenderPanic(logger, e, site, true).episodeId,
      () =>
        underItsBase(app, base, () => {
          const tree = pickRootTile(app, live);
          relateFields(tree, servedIds(app, options));
          const { result: tiles, rules } = collectingRules(
            () => renderTileToString(tree),
            options.nonce !== undefined,
          );
          return {
            html: `${styleToString(app, options, rules)}${tiles}`,
            meta: pageMeta(app, tree),
          };
        }),
    );
    logger.endTrigger();

    const episodes = logger.list();
    const [bootstrap, ...entered] = episodes.map((recorded, i) =>
      servedEpisode(recorded, (i === 0 ? left : enteredLeft[i - 1]) ?? [], app.decoders),
    );
    if (!bootstrap) {
      throw new Error("renderToString: bootstrap episode was not committed (in-flight effects?)");
    }
    for (const episode of episodes) options.onEpisode?.(episode);

    // An assigning loop would drop a slot named "__proto__".
    const slots: SsrSnapshot = Object.fromEntries(
      Object.entries(app.slots)
        .filter(([, meta]) => !meta.volatile)
        .map(([k]) => [k, live[k]]),
    );

    const snapshot: RenderedSnapshot = {
      kumiki: 2,
      route: servedPath,
      slots,
      bootstrap,
      entered,
      renderedAt: now(),
    };
    const { title, lang, dir } = meta;
    const head = headTags(meta).join("");
    return { html, title, head, lang, dir, snapshot, bootstrapEpisode: bootstrap };
  } finally {
    rendered._running = mounted;
    seedSlotDefaults(live, app.slots);
  }
}

/**
 * A `<style>` of the rules a mount of `app` puts in the page, for the page to have until then: the
 * `html` of {@link renderToString} starts with it, and what `renderTileToString` answers looks as it
 * does on a page only after it. What the mount writes on the body wins over the page's own rules,
 * which `!important` does in this layer.
 */
export const renderStylesToString = (
  app: AppShape,
  options: Pick<RenderToStringOptions, "styleHost" | "nonce"> = {},
): string => styleToString(app, options, "");

function styleToString(
  app: AppShape,
  { styleHost = "body", nonce }: Pick<RenderToStringOptions, "styleHost" | "nonce">,
  tileRules: string,
): string {
  const theme = currentThemeOf(app);
  // What is served for an element of a larger page leaves the page as it is.
  const page = styleHost === "body" ? servedPageCss() : "";
  const defaults = `${BASE_CSS}${page}${SURFACE_CSS}${TOOLTIP_CSS}${STATUS_CSS}${SWITCH_CSS}${CODE_CSS}${TABLE_CSS}`;
  // Named by the theme, as another app may be served in the same page.
  const name = theme ? ` data-kumiki-served="${textHash(JSON.stringify(theme))}"` : "";
  const from = `[${name.trim()}]`;
  const own = hostStyles(theme);
  const isOfRoot = ([property]: StyleDecl): boolean =>
    styleHost === "body" && property === COLOR_SCHEME;
  const rule = (selector: string, styles: StyleDecl[]): string =>
    `${selector} { ${styles.map(([property, value]) => `${property}: ${value} !important;`).join(" ")} }`;
  const themed =
    theme &&
    themeSheet(theme, `:where(${from} ~ *, ${from} ~ * *)`) +
      asDefaults(
        rule(
          styleHost,
          own.filter((style) => !isOfRoot(style)),
        ) + rule(":root", own.filter(isOfRoot)),
      );
  const css = `${defaults}${themed ?? ""}${tileRules}`.replaceAll("<", "\\3c ");
  return `<style${nonce ? ` nonce="${escapeAttr(nonce)}"` : ""}${name}>${css}</style>`;
}

/** What answers an HTTP request here when no provider does: the runtime's own, at `origin`. */
function requestsFrom(
  app: AppShape,
  origin: string | undefined,
): (cap: string) => CapabilityProvider | undefined {
  if (origin !== undefined && !isWebOrigin(origin)) {
    throw new TypeError(
      `renderToString: origin is ${JSON.stringify(origin)}, not an address such as "https://example.com"`,
    );
  }
  return (cap) => {
    const method = requestMethod(cap);
    if (method === undefined) return undefined;
    return (input, _caps, signal) => httpFetch(method, input, app.http, signal, origin);
  };
}

function isWebOrigin(origin: string): boolean {
  try {
    return /^https?:$/.test(new URL(origin).protocol);
  } catch {
    return false;
  }
}

/** What one render runs the app's effects with. */
type ServerPass = {
  readonly app: AppShape;
  readonly live: Record<string, unknown>;
  readonly caps: CapabilityRegistry;
  readonly logger: EpisodeLogger;
  /** The ids its reducers kept of the emits left to the page. */
  readonly leftIds: Set<string>;
  /** What it has run of the effects of `policy=once`. */
  readonly once: { readonly effect: string; readonly input: unknown }[];
  readonly fresh: FreshOks;
  /** What has had no result yet: what runs, by its `token`, and what is left to the page. */
  readonly unanswered: Set<Unanswered & { readonly token?: string }>;
};

/** `recorded` as the page is served it. The page runs what was `left`, so it has the arguments. */
function servedEpisode(
  recorded: Episode,
  left: readonly DeferredEmit[],
  decoders: AppShape["decoders"],
): Episode {
  const { deferred: logged } = recorded;
  return withheldEpisode(
    logged
      ? { ...recorded, deferred: left.map((emit, i) => served(emit, logged[i], decoders)) }
      : recorded,
  );
}

/** `emit` as a page is given it to run, `logged` being the same as the server's log keeps it. */
function served(
  emit: DeferredEmit,
  logged: DeferredEmit | undefined,
  decoders: AppShape["decoders"],
): DeferredEmit {
  const volatile = volatileTextsOf(emit.args, logged?.args ?? emit.args);
  const checks = decoders ? checksIn(emit.args, decoders) : [];
  return {
    ...emit,
    ...(volatile.length > 0 ? { volatile } : {}),
    ...(checks.length > 0 ? { checks } : {}),
  };
}

/** Where `value` holds one of `decoders`, which JSON has no text for. */
function checksIn(
  value: unknown,
  decoders: NonNullable<AppShape["decoders"]>,
  at: readonly string[] = [],
): HeldCheck[] {
  if (typeof value === "function") {
    const name = Object.keys(decoders).find((n) => decoders[n] === value);
    return name === undefined ? [] : [{ at, name }];
  }
  if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return [];
  return Object.entries(value).flatMap(([key, part]) => checksIn(part, decoders, [...at, key]));
}

/** What one run of a reducer writes and emits. */
type Batch = ReturnType<ReducerSpec["apply"]>;

/** Whether `run` gives a `volatile` slot a value the page does not start with, and is not sent. */
function keptFromThePage(
  run: Batch,
  live: Record<string, unknown>,
  slots: AppShape["slots"],
): boolean {
  return Object.entries(run.slots).some(
    ([name, value]) => slots[name]?.volatile && !valueEqual(value, live[name]),
  );
}

/** Whether a run of `reducer` on `payload` would do so. */
function keepsFromThePage(
  reducer: ReducerSpec,
  payload: Record<string, unknown>,
  { app: { slots }, live }: ServerPass,
): boolean {
  if (!Object.values(slots).some((slot) => slot.volatile)) return false;
  const run = withEnvRecord(() => reducer.apply(live, payload));
  return run.ok && keptFromThePage(run.value, live, slots);
}

/** Whether `effect` takes the app to another route, which ends the entry of this one. */
const leavesTheRoute = (app: AppShape, effect: string): boolean =>
  (effect === "navigate" || effect === "navigate-replace") && leftToThePage(app.effects, effect);

/** Whether what `effect` answers goes into a `volatile` slot, which the page is not sent. */
const answersToVolatile = (app: AppShape, effect: string): boolean =>
  app.reducers.some(
    ({ event, takesVolatile }) =>
      takesVolatile && event.kind === "effect" && event.effect === effect && event.outcome === "ok",
  );

/**
 * Starts the effects of the batch `emits` but those the page is to run, which go into `left` for
 * the page that hydrates this render: a standard effect, which this pass does not install, one of
 * the app's own whose capability nothing answers here, that answers with a stream, which a render
 * cannot wait for the end of, or whose answer the page would not be sent, and a cancel of one of
 * these. Taking a whole batch's at once keeps them ahead of any its results emit, as a mount
 * dispatches the batch before a result of it arrives.
 */
function launch(
  pass: ServerPass,
  emits: readonly EmitSpec[],
  left: DeferredEmit[],
): Promise<void>[] {
  const { app, caps, leftIds } = pass;
  const waits = ({ effect, args }: EmitSpec): boolean => {
    if (leftToThePage(app.effects, effect)) return true;
    const eff = own(app.effects, effect);
    if (!eff) return false;
    const { cap, stream } = eff;
    if (cap === "http.cancel") return leftIds.has(args[0] as string);
    if (!caps.has(cap)) return false;
    return (
      stream === true ||
      (needsThePage(cap) && !caps.provider(cap)) ||
      answersToVolatile(app, effect)
    );
  };
  const kept: EmitSpec[] = [];
  for (const emit of emits) {
    if (waits(emit)) leaveToThePage(pass, emit, left);
    else kept.push(emit);
  }
  return kept.map((emit) => dispatchEmit(pass, emit, left));
}

/** `token` names the effect that is left where it had already started. */
function leaveToThePage(
  { app, logger, leftIds, unanswered }: ServerPass,
  emit: EmitSpec,
  left: DeferredEmit[],
  token?: string,
): void {
  const { effect, args, id } = emit;
  const eff = own(app.effects, effect);
  if (id !== undefined) leftIds.add(id);
  if (eff?.cap === "http.cancel") {
    for (const other of unanswered) if (other.id === args[0]) unanswered.delete(other);
  } else if (token === undefined) {
    unanswered.add({ name: effect, id: emitId(eff, emit), input: args[0] });
  }
  const byPolicy = requestsApartBy(eff?.policy) !== "emit";
  if (left.length === 0) logger.recordDeferred(left, token);
  left.push({ effect, args, ...(id === undefined || byPolicy ? {} : { id }) });
}

/** Why the policy of `effect` sends nothing for `emit`, whose request is `id`, or null. */
function skipped(
  { once, fresh, unanswered }: ServerPass,
  { name, policy }: EffectSpec,
  { args: [input = null], refetch }: EmitSpec,
  id: string,
): SkipReason | null {
  switch (policy?.kind) {
    case "once":
      if (once.some((ran) => ran.effect === name && valueEqual(ran.input, input))) return "once";
      once.push({ effect: name, input });
      return null;
    case "skip-while-running":
      return isUnanswered(unanswered, id) ? "running" : null;
    case "share":
      if (refetch) return null;
      if (isUnanswered(unanswered, id)) return "running";
      return isFresh(fresh, id) ? "fresh" : null;
    default:
      return null;
  }
}

/** Ends the requests of `id`, which a newer one replaces: no reducer gets their results. */
function supersede({ unanswered, logger }: ServerPass, id: string): void {
  for (const older of unanswered) {
    if (older.id !== id || older.token === undefined) continue;
    unanswered.delete(older);
    logger.cancelPendingEffect(older.token, older.name);
  }
}

async function dispatchEmit(pass: ServerPass, emit: EmitSpec, left: DeferredEmit[]): Promise<void> {
  const { app, live, caps, logger, unanswered } = pass;
  const effect = own(app.effects, emit.effect);
  if (!effect) {
    // No effect-start / effect-cancel pair, unlike a refused capability: with no effect there is
    // nothing to start, and the live dispatcher records the panic step alone too.
    logger.recordPanic(reportRefusedEmit(emit.effect, { category: "effect" }));
    return;
  }
  const id = emitId(effect, emit);
  const input = emit.args[0];
  const why = skipped(pass, effect, emit, id);
  if (why !== null) {
    logger.recordEffectSkip(emit.effect, input, why);
    return;
  }
  if (isGatedCap(effect.cap) && !caps.has(effect.cap)) {
    const token = logger.recordEffectStart(emit.effect, input);
    logger.recordPanic(
      reportRefusedEmit(emit.effect, { category: "capability", cap: effect.cap }),
      token,
    );
    logger.cancelPendingEffect(token, emit.effect);
    return;
  }
  const { kind } = effect.policy ?? {};
  if (kind === "latest" || kind === "latest-per-key" || kind === "share") supersede(pass, id);
  const token = logger.recordEffectStart(emit.effect, input);
  const running = { name: emit.effect, id, input, token };
  unanswered.add(running);
  // Never aborted: a render waits for each of its effects.
  const result = await runEffect(effect, input, caps, new AbortController().signal);
  if (!unanswered.has(running)) return;
  if (result.kind === "err" && result.unheld) {
    unanswered.delete(running);
    reportEffectThrow(emit.effect, noErrorFor(result), logger, token);
    logger.cancelPendingEffect(token, emit.effect);
    return;
  }
  const reached = reducersReached(app, emit.effect, result.kind, result.value);
  const payloadOf = (r: ReducerSpec) =>
    resultPayload(r, { effect: emit.effect, value: result.value, input });
  // What renews a sign-in is the page's: the server's answer to it would not reach the browser. Nor
  // does what a reducer puts in a `volatile` slot.
  if (
    (result.kind === "err" && app.http?.renewal?.needed(effect, result.value)) ||
    reached.some((r) => keepsFromThePage(r, payloadOf(r), pass))
  ) {
    leaveToThePage(pass, emit, left, token);
    logger.cancelPendingEffect(token, emit.effect);
    return;
  }
  unanswered.delete(running);
  if (result.kind === "ok") keepFresh(pass.fresh, effect.policy, id);
  const exitScope = logger.recordEffectEnd(token, emit.effect, result.kind, result.value);
  let started: Promise<void>[] = [];
  try {
    const dirty: string[] = [];
    const followUps: EmitSpec[] = [];
    for (const r of reached) {
      const payload = payloadOf(r);
      const run = withEnvRecord(() => r.apply(live, payload));
      followUps.push(...takeRun(r, run, payload, pass, dirty));
    }
    // A reducer that panics or is refused still took the result, as a mount counts it.
    if (result.kind === "err" && reached.length === 0) {
      reportUnhandledEffectError(emit.effect, result.value);
    }
    started = launch(pass, followUps, left);
    if (dirty.length > 0) logger.recordSignalUpdate(dirty);
  } finally {
    // Closed before the follow-ups are waited for, as another episode's results come meanwhile.
    exitScope();
  }
  await Promise.all(started);
}

/** Records the `outcome` of `r`'s step and returns what it emitted: nothing when it panicked or its batch was refused. */
function takeRun(
  r: AppShape["reducers"][number],
  outcome: EnvScopeOutcome<Batch>,
  payload: Record<string, unknown>,
  { app: { slots: slotMetas }, live, logger }: ServerPass,
  dirtyAcc: string[],
): EmitSpec[] {
  const envReads = outcome.env.reads;
  if (!outcome.ok) {
    // Route SSR panics through the same panicInfo pipeline as the live path so stack + Error.cause survive into the bootstrap episode.
    logger.recordPanic({
      ...panicInfo(outcome.error, "hydrate"),
      location: `reducer "${r.name}"`,
      name: r.name,
      envReads,
      volatile: volatileAtPanic(r, payload, live, slotMetas),
    });
    return [];
  }
  const applied = outcome.value;
  const refused = refusedWrites(applied, slotMetas);
  const volatile = volatileValues(live, applied, slotMetas);
  if (refused.length > 0) {
    reportRejectedBatch(r.name, refused, slotMetas);
    logger.recordReducer(r.name, [], [], envReads, volatile, true);
    return [];
  }
  const { diffs, dirty } = commitSlots(live, applied.slots, slotMetas);
  logger.recordReducer(
    r.name,
    diffs,
    applied.emits.map((e) => e.effect),
    envReads,
    volatile,
  );
  dirtyAcc.push(...dirty);
  return applied.emits;
}
