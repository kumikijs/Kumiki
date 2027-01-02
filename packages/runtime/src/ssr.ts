import { asDefaults, BASE_CSS, servedPageCss } from "./core/base-sheet.ts";
import { withEnvRecord } from "./core/env.ts";
import { seedInitialValues } from "./core/initial.ts";
import { recordRenderPanic, withRenderingApp } from "./core/rendering.ts";
import { pickRootTile, unmatchedPattern } from "./core/route.ts";
import { commitSlots, refusedWrites, volatileAtPanic, volatileValues } from "./core/slot-write.ts";
import { currentThemeOf } from "./core/theme.ts";
import { hostStyles, themeSheet } from "./core/theme-sheet.ts";
import { own, seedSlotDefaults } from "./core/types.ts";
import {
  type AppShape,
  type CapabilityProvider,
  type CapabilityRegistry,
  type EmitSpec,
  type MountedApp,
  NONE,
  type ParsedRoute,
  pageTitle,
  panicInfo,
  type RedirectEntry,
  type RoutingImpl,
  reportPanic,
  reportRefusedEmit,
  reportRejectedBatch,
  reportUnhandledEffectError,
  type SsrSnapshot,
} from "./core.ts";
import { isGatedCap, reducersReached, resultPayload, runEffect } from "./effects.ts";
import {
  createEpisodeLogger,
  type DeferredEmit,
  type Episode,
  type EpisodeLogger,
  withheldEpisode,
} from "./episode.ts";
import { relateFields } from "./relate-fields.ts";
import { basePath, isOnePage, outsideBase, pathBelow, resolveTarget } from "./route-target.ts";
import { followRedirects, normalizeLocation, splitPath } from "./router.ts";
import { escapeAttr } from "./ssr-render/html.ts";
import { collectingRules } from "./ssr-render/style.ts";
import { renderTileToString } from "./ssr-render.ts";
import { leftToThePage, needsThePage } from "./standard-effects.ts";
import { textHash } from "./text-hash.ts";
import { SURFACE_CSS } from "./tiles-overlay.ts";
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
  /** Host capability providers — same shape as `MountOptions.providers`. */
  providers?: Record<string, CapabilityProvider>;
  /**
   * Handed the bootstrap episode whole, with what each effect was given and answered, for a log the
   * server keeps: `kumiki replay` runs it again. It is not for the page, whose `snapshot` leaves
   * those values out.
   */
  onEpisode?: (episode: Episode) => void;
  /** Test seam — wall-clock by default. */
  now?: () => number;
  /** Test seam — ULID-shape episode ids by default. */
  idGen?: () => string;
};

export type RenderedSnapshot = {
  kumiki: 1;
  route: string;
  slots: SsrSnapshot;
  /** The `app.init` chain, its effects' values {@link Episode.withheld}. */
  bootstrap: Episode;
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
  snapshot: RenderedSnapshot;
  /** The snapshot's `bootstrap`. */
  bootstrapEpisode: Episode;
};

// What computing an `app.init` entry's arguments threw is reported as the live mount reports it,
// at the effect, and the entry launches nothing.
function reportInitThrow(effect: string, e: unknown, logger: EpisodeLogger): void {
  const location = `effect "${effect}"`;
  reportPanic(location, e);
  logger.recordPanic({ ...panicInfo(e, "effect"), location });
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
          path: servedPath,
          pattern:
            declared(servedPath)[0]?.pattern ??
            (app.routes?.length ? unmatchedPattern(app.routes) : servedPath),
          params: {},
          query: {},
          hash: NONE,
        };
  live.route = parsedRoute;

  const now = options.now ?? (() => Date.now());
  const loggerOpts: Parameters<typeof createEpisodeLogger>[0] = { now };
  if (options.idGen) loggerOpts.idGen = options.idGen;
  const logger = createEpisodeLogger(loggerOpts);

  const caps: CapabilityRegistry = {
    has: (cap: string) => app.caps.includes(cap),
    provider: (cap: string) => options.providers?.[cap],
  };

  const left: LeftToThePage = { emits: [], ids: new Set() };

  try {
    logger.beginTrigger({ kind: "ssr.hydrate", target: servedPath });
    await Promise.all(
      app.init.map(async (entry) => {
        if ("thrown" in entry) return reportInitThrow(entry.effect, entry.thrown, logger);
        for (const emit of deferToThePage(app, [entry], caps, left)) {
          await dispatchEmit(app, live, emit, caps, logger, left);
        }
      }),
    );
    // Before `endTrigger`: the render is the bootstrap chain's last step, so a
    // panic an `error-boundary` catches in it lands on that episode.
    const { html, title } = withRenderingApp(
      app,
      (e, site) => recordRenderPanic(logger, e, site, true).episodeId,
      () =>
        underItsBase(app, base, () => {
          const tree = pickRootTile(app, live);
          relateFields(tree);
          const { result: tiles, rules } = collectingRules(() => renderTileToString(tree));
          return {
            html: `${styleToString(app, options, rules)}${tiles}`,
            title: pageTitle(app, tree),
          };
        }),
    );
    if (left.emits.length > 0) logger.recordDeferred(left.emits);
    logger.endTrigger();

    const list = logger.list();
    const recorded = list[list.length - 1];
    if (!recorded) {
      throw new Error("renderToString: bootstrap episode was not committed (in-flight effects?)");
    }
    options.onEpisode?.(recorded);
    // The page runs a deferred effect, so it is served the arguments themselves.
    const bootstrap = withheldEpisode(
      recorded.deferred
        ? { ...recorded, deferred: left.emits.map((d, i) => served(d, recorded.deferred?.[i])) }
        : recorded,
    );

    // An assigning loop would drop a slot named "__proto__".
    const slots: SsrSnapshot = Object.fromEntries(
      Object.entries(app.slots)
        .filter(([, meta]) => !meta.volatile)
        .map(([k]) => [k, live[k]]),
    );

    const snapshot: RenderedSnapshot = {
      kumiki: 1,
      route: servedPath,
      slots,
      bootstrap,
      renderedAt: now(),
    };
    return { html, title, snapshot, bootstrapEpisode: bootstrap };
  } finally {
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
  const defaults = `${BASE_CSS}${page}${SURFACE_CSS}${STATUS_CSS}`;
  // Named by the theme, as another app may be served in the same page.
  const name = theme ? ` data-kumiki-served="${textHash(JSON.stringify(theme))}"` : "";
  const from = `[${name.trim()}]`;
  const own = hostStyles(theme).map(([property, value]) => `${property}: ${value} !important;`);
  const themed =
    theme &&
    themeSheet(theme, `:where(${from} ~ *, ${from} ~ * *)`) +
      asDefaults(`${styleHost} { ${own.join(" ")} }`);
  const css = `${defaults}${themed ?? ""}${tileRules}`.replaceAll("<", "\\3c ");
  return `<style${nonce ? ` nonce="${escapeAttr(nonce)}"` : ""}${name}>${css}</style>`;
}

/** What a render leaves to the page that hydrates it, and the ids its reducers kept of these emits. */
type LeftToThePage = { readonly emits: DeferredEmit[]; readonly ids: Set<string> };

/** `emit` as a page is given it to run, `logged` being the same as the server's log keeps it. */
function served(emit: DeferredEmit, logged: DeferredEmit | undefined): DeferredEmit {
  const volatile = volatileTextsOf(emit.args, logged?.args ?? emit.args);
  return volatile.length > 0 ? { ...emit, volatile } : emit;
}

/**
 * Move the effects of the batch `emits` that act on a page into `left`, and return the rest for
 * this pass to run: a standard effect, which this pass does not install, one of the app's own whose
 * capability only a page can answer, unless the server was given a provider for it, and a cancel of
 * one of these. Each waits for the page that hydrates this render. Taking a whole batch's at once
 * keeps them ahead of any its results emit, as a mount dispatches the batch before a result of it
 * arrives.
 */
function deferToThePage(
  app: AppShape,
  emits: readonly EmitSpec[],
  caps: CapabilityRegistry,
  left: LeftToThePage,
): EmitSpec[] {
  const waits = ({ effect, args }: EmitSpec): boolean => {
    if (leftToThePage(app.effects, effect)) return true;
    const cap = own(app.effects, effect)?.cap;
    if (cap === undefined) return false;
    if (cap === "http.cancel") return left.ids.has(args[0] as string);
    return needsThePage(cap) && !caps.provider(cap);
  };
  const kept: EmitSpec[] = [];
  for (const emit of emits) {
    if (waits(emit)) leaveToThePage(app, emit, left);
    else kept.push(emit);
  }
  return kept;
}

function leaveToThePage(app: AppShape, { effect, args, id }: EmitSpec, left: LeftToThePage): void {
  if (id !== undefined) left.ids.add(id);
  // Under `latest` and `latest-per-key` the page has the id from the policy.
  const byPolicy = own(app.effects, effect)?.policy?.kind.startsWith("latest");
  left.emits.push({ effect, args, ...(id === undefined || byPolicy ? {} : { id }) });
}

async function dispatchEmit(
  app: AppShape,
  live: Record<string, unknown>,
  emit: EmitSpec,
  caps: CapabilityRegistry,
  logger: EpisodeLogger,
  left: LeftToThePage,
): Promise<void> {
  const effect = Object.hasOwn(app.effects, emit.effect) ? app.effects[emit.effect] : undefined;
  if (!effect) {
    // No effect-start / effect-cancel pair, unlike a refused capability: with no effect there is
    // nothing to start, and the live dispatcher records the panic step alone too.
    logger.recordPanic(reportRefusedEmit(emit.effect, { category: "effect" }));
    return;
  }
  const input = emit.args[0];
  if (isGatedCap(effect.cap) && !caps.has(effect.cap)) {
    const token = logger.recordEffectStart(emit.effect, input);
    logger.recordPanic(
      reportRefusedEmit(emit.effect, { category: "capability", cap: effect.cap }),
      token,
    );
    logger.cancelPendingEffect(token, emit.effect);
    return;
  }
  const token = logger.recordEffectStart(emit.effect, input);
  // Never aborted: a render waits for each of its effects.
  const result = await runEffect(effect, input, caps, new AbortController().signal);
  if (result.kind === "err" && app.http?.renewal?.needed(effect, result.value)) {
    // What renews a sign-in is the page's: the server's answer to it would not reach the browser.
    leaveToThePage(app, emit, left);
    logger.cancelPendingEffect(token, emit.effect);
    return;
  }
  const exitScope = logger.recordEffectEnd(token, emit.effect, result.kind, result.value);
  try {
    const dirty: string[] = [];
    const followUps: EmitSpec[] = [];
    const reached = reducersReached(app, emit.effect, result.kind, result.value);
    for (const r of reached) {
      const payload = resultPayload(r, { effect: emit.effect, value: result.value, input });
      followUps.push(...applyReducerOnSsr(r, live, app.slots, payload, logger, dirty));
    }
    // A reducer that panics or is refused still took the result, as a mount counts it.
    if (result.kind === "err" && reached.length === 0) {
      reportUnhandledEffectError(emit.effect, result.value);
    }
    for (const nextEmit of deferToThePage(app, followUps, caps, left)) {
      await dispatchEmit(app, live, nextEmit, caps, logger, left);
    }
    if (dirty.length > 0) logger.recordSignalUpdate(dirty);
  } finally {
    exitScope();
  }
}

/** Records `r`'s step and returns what it emitted: nothing when it panicked or its batch was refused. */
function applyReducerOnSsr(
  r: AppShape["reducers"][number],
  live: Record<string, unknown>,
  slotMetas: AppShape["slots"],
  payload: Record<string, unknown>,
  logger: EpisodeLogger,
  dirtyAcc: string[],
): EmitSpec[] {
  const outcome = withEnvRecord(() => r.apply(live, payload));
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
