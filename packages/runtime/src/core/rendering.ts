import type { Episode, EpisodeLogger } from "../episode.ts";
import { pageState } from "./page-state.ts";
import { type PanicRecord, panicInfo } from "./panic.ts";
import type { AppShape, MountedApp } from "./types.ts";

export const ROOT_ATTR = "data-kumiki-root";

const appByRoot = pageState("appByRoot", () => new WeakMap<Element, MountedApp>());

export function registerAppRoot(target: Element, app: AppShape): void {
  appByRoot.set(target, app as MountedApp);
  target.setAttribute(ROOT_ATTR, (app as MountedApp)._styles?.key ?? "");
}

/** No-op unless `app` is the current registrant, so disposing an older mount
 *  of the same target never unhooks a newer one. */
export function unregisterAppRoot(target: Element, app: AppShape): void {
  if (appByRoot.get(target) !== app) return;
  appByRoot.delete(target);
  target.removeAttribute(ROOT_ATTR);
}

export function resolveApp(el: Element | null | undefined): MountedApp | undefined {
  let node: Element | null = el ?? null;
  while (node) {
    const root = node.closest(`[${ROOT_ATTR}]`);
    if (root) {
      const app = appByRoot.get(root);
      if (app) return app;
      node = root.parentElement ?? shadowHost(root);
      continue;
    }
    node = shadowHost(node);
  }
  return host[RENDERING] ?? undefined;
}

function shadowHost(el: Element): Element | null {
  const rootNode = el.getRootNode();
  return typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot ? rootNode.host : null;
}

/** The app whose synchronous render pass is currently executing, if any. */
export function getRenderingApp(): MountedApp | undefined {
  return host[RENDERING] ?? undefined;
}

/** `view` is there only while one view's render pass is running: that view's host. */
const rendering = pageState("rendering", (): { view?: Element | undefined } => ({}));

export function getRenderingView(): Element | undefined {
  return rendering.view;
}

/** Bracket one view's render pass; saved/restored like {@link withRenderingApp}. */
export function withRenderingView<T>(view: Element, fn: () => T): T {
  const prev = rendering.view;
  rendering.view = view;
  try {
    return fn();
  } finally {
    rendering.view = prev;
  }
}

/** `episodeId` is the episode the `panic` step landed on; `undefined` with no logger, no open episode, or a logger that threw. */
export type RenderPanic = { rec: PanicRecord; episodeId: string | undefined };

/**
 * Where a panic an `error-boundary` caught in a render pass goes: records it as a handled `panic`
 * step at `site` (or, in the render that ends hydration, records nothing) and returns the id of
 * the episode its fallback names.
 */
export type RenderPanicSink = (e: unknown, site: string) => string | undefined;

let warnedLogger = false;

/**
 * `read` against a host logger, or `undefined` once it throws: a boundary records from inside
 * the tile's own catch, so a logger that throws costs the episode id rather than the fallback.
 */
export function fromLogger<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (e) {
    if (!warnedLogger) {
      warnedLogger = true;
      console.warn("kumiki: the episode logger threw; episode-id will be None", e);
    }
    return undefined;
  }
}

export function recordRenderPanic(
  logger: EpisodeLogger | null | undefined,
  e: unknown,
  site: string,
  handled?: boolean,
): RenderPanic {
  const rec = panicInfo(e, "tile-render");
  const tile = handled ? site : rec.location;
  // A host logger's `recordPanic` may record the step and return no id, so fall back to the
  // open episode as `fireAppError` does.
  const episodeId = fromLogger(
    () => logger?.recordPanic({ ...rec, location: site, tile, handled }) ?? logger?.currentId(),
  );
  return { rec, episodeId };
}

/** Whether `ep` holds the step an `error-boundary` that caught `e` at `site` records. */
export function holdsCaughtPanic(ep: Episode, e: unknown, site: string): boolean {
  const { message } = panicInfo(e, "tile-render");
  return ep.steps.some(
    (s) => s.kind === "panic" && s.handled && s.location === site && s.message === message,
  );
}

// On globalThis because a `bundle: true` app carries its own inlined runtime: the
// `_s.boundaryPanic` that reports belongs to that copy, the `mount` that renders to the tool's,
// and a module-local would record the panic nowhere. Shared with other runtime copies: keep the
// signature primitive, and change the key when it changes.
const PANICS = "__kumikiRenderPanic__";
// The same holds for the app a render pass draws: that copy's `_s.token` reads the theme from it.
// Another copy reads only `AppShape` fields from it (`themes`, `themeName`, `live`), so change the
// key when what it reads changes. Non-null only while a render pass is running.
const RENDERING = "__kumikiRenderingApp__";
const host = globalThis as {
  [PANICS]?: RenderPanicSink | null | undefined;
  [RENDERING]?: MountedApp | null | undefined;
};

export function recordInRenderPass(e: unknown, site: string): RenderPanic {
  const id = host[PANICS]?.(e, site);
  return { rec: panicInfo(e, "tile-render"), episodeId: typeof id === "string" ? id : undefined };
}

// `panics` is the caller's rather than the app's: `renderToString` renders the same AppShape a
// mount does, into its own bootstrap log.
export function withRenderingApp<T>(app: AppShape, panics: RenderPanicSink, fn: () => T): T {
  const prev = host[RENDERING];
  const prevPanics = host[PANICS];
  host[RENDERING] = app as MountedApp;
  host[PANICS] = panics;
  try {
    return fn();
  } finally {
    host[RENDERING] = prev;
    host[PANICS] = prevPanics;
  }
}

const warnedUnresolved = new WeakSet<Element>();

export function warnUnresolvedEvent(el: Element, what: string): void {
  if (warnedUnresolved.has(el)) return;
  warnedUnresolved.add(el);
  console.warn(`kumiki: ${what} fired on an element outside any mount root; ignored`, el);
}
