import {
  type AppShape,
  type BuiltinEffectName,
  type CapabilityProvider,
  type CapabilityRegistry,
  computeSlotDiffs,
  type EmitSpec,
  initialValues,
  NONE,
  type ParsedRoute,
  panicInfo,
  pickRootTile,
  type RedirectEntry,
  type RoutingImpl,
  readStatus,
  recordRenderPanic,
  reportPanic,
  reportRefusedEmit,
  reportRejectedBatch,
  reportUnhandledEffectError,
  runEffect,
  type SsrSnapshot,
  withEnvRecord,
  withRenderingApp,
} from "./core.ts";
import { createEpisodeLogger, type Episode, type EpisodeLogger } from "./episode.ts";
import { followRedirects, normalizeLocation, resolveTarget, splitPath } from "./router.ts";
import { renderTileToString } from "./ssr-render.ts";

export type RenderToStringOptions = {
  route?: string;
  routing?: RoutingImpl;
  /** Host capability providers — same shape as `MountOptions.providers`. */
  providers?: Record<string, CapabilityProvider>;
  /** Test seam — wall-clock by default. */
  now?: () => number;
  /** Test seam — ULID-shape episode ids by default. */
  idGen?: () => string;
};

export type RenderedSnapshot = {
  kumiki: 1;
  route: string;
  slots: SsrSnapshot;
  bootstrap: Episode;
  renderedAt: number;
};

export type RenderToStringResult = {
  html: string;
  snapshot: RenderedSnapshot;
  bootstrapEpisode: Episode;
};

/**
 * Renders into the app's shared `app.live`, so concurrent renders of one app mix slot values:
 * await each before the next, and read state from the result, not from `app.live`.
 */
export async function renderToString(
  app: AppShape,
  options: RenderToStringOptions = {},
): Promise<RenderToStringResult> {
  // Held as the client's router holds the URL it is at, so the server lands where the client would.
  const routePath = normalizeLocation(options.route ?? "/");

  if (!app.live) app.live = {};
  const live = app.live;
  Object.assign(live, initialValues(app.slots));

  // Without the routing module, a path names the pattern it is, as the URL parser writes it.
  const declared = (path: string) =>
    app.routes?.filter((r) => normalizeLocation(r.pattern) === path) ?? [];
  const requested = splitPath(routePath);
  const redirectTo = options.routing
    ? options.routing.findRedirect(app.routes, requested)
    : followRedirects(requested.pathname, (path) => {
        const to = declared(path).find((r): r is RedirectEntry => "redirectTo" in r)?.redirectTo;
        return to === undefined ? null : resolveTarget(to, splitPath(path));
      });
  // Each step of the chain is resolved against the path it redirects from.
  const servedPath = redirectTo ?? routePath;

  const parsedRoute: ParsedRoute =
    options.routing && app.routes && app.routes.length > 0
      ? options.routing.parseLocation(app.routes, splitPath(servedPath))
      : {
          path: servedPath,
          pattern: declared(servedPath)[0]?.pattern ?? servedPath,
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

  try {
    logger.beginTrigger({ kind: "ssr.hydrate", target: servedPath });
    await Promise.all(
      app.init.map((entry) =>
        "thrown" in entry
          ? reportInitThrow(entry.effect, entry.thrown, logger)
          : dispatchEmit(app, live, entry, caps, logger),
      ),
    );
    // Before `endTrigger`: the render is the bootstrap chain's last step, so a
    // panic an `error-boundary` catches in it lands on that episode.
    const html = withRenderingApp(
      app,
      (e, site) => recordRenderPanic(logger, e, site, true).episodeId,
      () => renderTileToString(pickRootTile(app, live)),
    );
    logger.endTrigger();

    const list = logger.list();
    const bootstrap = list[list.length - 1];
    if (!bootstrap) {
      throw new Error("renderToString: bootstrap episode was not committed (in-flight effects?)");
    }

    const slots: SsrSnapshot = {};
    for (const [k, meta] of Object.entries(app.slots)) {
      if (meta.volatile) continue;
      slots[k] = live[k];
    }

    const snapshot: RenderedSnapshot = {
      kumiki: 1,
      route: servedPath,
      slots,
      bootstrap,
      renderedAt: now(),
    };
    return { html, snapshot, bootstrapEpisode: bootstrap };
  } finally {
    for (const [k, meta] of Object.entries(app.slots)) live[k] = meta.value;
  }
}

// A mount installs the standard effects and this pass does not, so an emit of one that finds no
// entry here is skipped unreported: it names an effect this pass does not run, not a missing one.
// Keyed by `BuiltinEffectName`, so a standard effect added there is a type error here until listed.
const STANDARD_EFFECT_TABLE: { readonly [N in BuiltinEffectName]: true } = {
  log: true,
  navigate: true,
  "navigate-replace": true,
  "navigate-back": true,
  "scroll-to": true,
  toast: true,
  confirm: true,
};
const STANDARD_EFFECTS: ReadonlySet<string> = new Set(Object.keys(STANDARD_EFFECT_TABLE));

// What computing an `app.init` entry's arguments threw is reported as the live mount reports it,
// at the effect, and the entry launches nothing.
function reportInitThrow(effect: string, e: unknown, logger: EpisodeLogger): void {
  const location = `effect "${effect}"`;
  reportPanic(location, e);
  logger.recordPanic({ ...panicInfo(e, "effect"), location });
}

async function dispatchEmit(
  app: AppShape,
  live: Record<string, unknown>,
  emit: EmitSpec,
  caps: CapabilityRegistry,
  logger: EpisodeLogger,
): Promise<void> {
  const effect = Object.hasOwn(app.effects, emit.effect) ? app.effects[emit.effect] : undefined;
  if (!effect) {
    if (STANDARD_EFFECTS.has(emit.effect)) return;
    // No effect-start / effect-cancel pair, unlike a refused capability: with no effect there is
    // nothing to start, and the live dispatcher records the panic step alone too.
    logger.recordPanic(reportRefusedEmit(emit.effect, { category: "effect" }));
    return;
  }
  const input = emit.args[0];
  if (effect.cap !== "" && !caps.has(effect.cap)) {
    const token = logger.recordEffectStart(emit.effect, input);
    logger.recordPanic(
      reportRefusedEmit(emit.effect, { category: "capability", cap: effect.cap }),
      token,
    );
    logger.cancelPendingEffect(token, emit.effect);
    return;
  }
  const token = logger.recordEffectStart(emit.effect, input);
  const result = await runEffect(effect, input, caps);
  const exitScope = logger.recordEffectEnd(token, emit.effect, result.kind, result.value);
  // What the live dispatcher hands the same reducers: `$2` is the emit's input.
  const payload = { $1: result.value, $2: input };
  try {
    const dirty: string[] = [];
    let matched = 0;
    const followUps: EmitSpec[] = [];
    for (const r of app.reducers) {
      if (
        r.event.kind !== "effect" ||
        r.event.effect !== emit.effect ||
        r.event.outcome !== result.kind
      ) {
        continue;
      }
      // A reducer that panics or is refused still took the result, as a mount counts it.
      matched++;
      followUps.push(...applyReducerOnSsr(r, live, app.slots, payload, logger, dirty));
    }
    if (result.kind === "err" && app.http) {
      const status = readStatus(result.value);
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
          const r = app.reducers.find((x) => x.name === name);
          if (r) {
            matched++;
            followUps.push(...applyReducerOnSsr(r, live, app.slots, payload, logger, dirty));
          }
        }
      }
    }
    if (result.kind === "err" && matched === 0) {
      reportUnhandledEffectError(emit.effect, result.value);
    }
    for (const nextEmit of followUps) {
      await dispatchEmit(app, live, nextEmit, caps, logger);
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
      ...(envReads.length > 0 ? { envReads } : {}),
    });
    return [];
  }
  const applied = outcome.value;
  const { diffs, dirty, rejected } = computeSlotDiffs(live, applied, slotMetas);
  if (rejected.length > 0) {
    reportRejectedBatch(r.name, rejected);
    logger.recordReducer(r.name, [], [], envReads);
    return [];
  }
  logger.recordReducer(
    r.name,
    diffs,
    applied.emits.map((e) => e.effect),
    envReads,
  );
  dirtyAcc.push(...dirty);
  return applied.emits;
}
