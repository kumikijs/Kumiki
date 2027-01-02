import { goOnFrom } from "./arrival.ts";
import {
  type AppShape,
  type BuiltinEffects,
  fillNames,
  type LocationLike,
  type MountedApp,
  type NavContext,
  NONE,
  overridableInvoke,
  type ParsedRoute,
  percentEncoded,
  type RedirectEntry,
  type Router,
  type RoutingImpl,
  shownResult,
  someOf,
  unmatchedPattern,
} from "./core.ts";
import { keyedEntries, numberedEntries } from "./history-entries.ts";
import {
  BASE_ORIGIN,
  basePath,
  isOnePage,
  leavesOrigin,
  onOriginOf,
  outsideBase,
  pathBelow,
  resolveTarget,
  underBase,
} from "./route-target.ts";
import {
  filledTemplate,
  filledWithDots,
  formEncoded,
  type Keyed,
  withQuery,
} from "./url-template.ts";

export { createNavigation } from "./navigation.ts";

/** Where a router keeps the app's location. */
type LocationSource = Required<Omit<Router, "read" | "locate">> & {
  /** The location, or `null` on a page outside the base path, where the app has none. */
  at(): LocationLike | null;
};

function historySource(base: string): LocationSource {
  const entries = typeof navigation === "undefined" ? numberedEntries() : keyedEntries(navigation);
  let returning: { entry: string; settled: (there: boolean) => void } | undefined;
  return {
    at: () => {
      const pathname = pathBelow(base, location.pathname);
      return pathname === null ? null : { pathname, search: location.search, hash: location.hash };
    },
    push: (p) => entries.push(underBase(base, p)),
    replace: (p) => entries.replace(underBase(base, p)),
    back: () => history.back(),
    entry: entries.current,
    returnTo(entry, settled) {
      if (entry === undefined || entry === entries.current()) {
        settled(entry !== undefined);
        return;
      }
      const wanted = { entry, settled };
      returning = wanted;
      entries.goTo(entry, () => {
        if (returning !== wanted) return;
        returning = undefined;
        settled(false);
      });
    },
    subscribe: (cb) => {
      const h = (): void => {
        const wanted = returning;
        returning = undefined;
        if (entries.arrived(wanted?.entry)) wanted?.settled(true);
        else cb();
      };
      window.addEventListener("popstate", h);
      return () => window.removeEventListener("popstate", h);
    },
  };
}

export function splitPath(p: string): LocationLike {
  let rest = p || "/";
  let hash = "";
  const hi = rest.indexOf("#");
  if (hi !== -1) {
    hash = rest.slice(hi);
    rest = rest.slice(0, hi);
  }
  let search = "";
  const qi = rest.indexOf("?");
  if (qi !== -1) {
    search = rest.slice(qi);
    rest = rest.slice(0, qi);
  }
  return { pathname: rest || "/", search, hash };
}

/**
 * A path the app is at, held as a browser's `location` holds that URL: `/a/../b` as `/b`, `/あ`
 * percent-encoded, and `//foo` kept as a path, since here it is not a target naming a host.
 */
export function normalizeLocation(path: string): string {
  const p = path || "/";
  try {
    const url = new URL(p[0] === "/" ? BASE_ORIGIN + p : p, `${BASE_ORIGIN}/`);
    if (url.origin === BASE_ORIGIN) return url.pathname + url.search + url.hash;
  } catch {
    // Not a URL at all (`http://[`).
  }
  return p;
}

/** What a link click or a `navigate` / `navigate-replace` does with its target. */
export type TargetDisposition =
  /** This app's router can serve it. */
  | "route"
  /** Outside the app but an ordinary navigation: the browser can take it. */
  | "browser"
  /** Neither — a scheme this runtime does not hand out, or no URL at all. Refused. */
  | "unsafe";

const BROWSER_SCHEMES = new Set(["http:", "https:", "mailto:", "tel:", "sms:"]);

/**
 * `to`, a target that names an origin of its own, read as the document reads an `href`: against
 * its base URL, which a sandboxed frame's `about:srcdoc` takes from its parent. A server has no
 * document, and there a `//host` still names a host. `null` for one that is no URL there.
 */
function asHref(to: string): URL | null {
  try {
    return new URL(to, typeof document !== "undefined" ? document.baseURI : BASE_ORIGIN);
  } catch {
    return null;
  }
}

function onPageOrigin(target: URL): boolean {
  return typeof location !== "undefined" && onOriginOf(location, target);
}

/** A target's disposition, with the URL it names when it names an origin of its own and is one. */
function judged(
  to: string,
  base: string,
):
  | { disposition: "route"; target: URL | null }
  | { disposition: "unsafe"; target: URL | null }
  | { disposition: "browser"; target: URL } {
  if (!leavesOrigin(to)) return { disposition: "route", target: null };
  const target = asHref(to);
  if (target === null) return { disposition: "unsafe", target };
  if (onPageOrigin(target)) {
    const inside = pathBelow(base, target.pathname) !== null;
    return { disposition: inside ? "route" : "browser", target };
  }
  return BROWSER_SCHEMES.has(target.protocol)
    ? { disposition: "browser", target }
    : { disposition: "unsafe", target };
}

/**
 * Judged as the browser judges an `href` in the page, under either router. `base` is the app's
 * base path: a URL of the page's origin outside it is another app's.
 */
export function targetDisposition(to: string, base?: string): TargetDisposition {
  return judged(to, basePath(base)).disposition;
}

/** Where a link leads, and, where no click on it is followed, why its `params` say so. */
export type LinkTarget = { to: string; refused?: string };

/** Why no click on a link to `target` is followed, or nothing where one is. */
export function linkRefusal({ to, refused }: LinkTarget, base?: string): string | undefined {
  return refused ?? (targetDisposition(to, base) === "unsafe" ? refusal(to) : undefined);
}

/**
 * The `href` of a link to `target`, and none for one a click is refused: the browser follows an
 * `href` without the click handler for a modified click, "open in new tab", and a served page whose
 * script has not run.
 */
export function linkHref(target: LinkTarget, base?: string): string | undefined {
  if (linkRefusal(target, base) !== undefined) return undefined;
  return underBase(basePath(base), target.to);
}

/**
 * Why `to`, which `targetDisposition` finds `"unsafe"`, is refused. It names the scheme, or shows
 * the target cut short where it is no URL: a `data:` target can run to megabytes.
 */
function refusal(to: string): string {
  const target = asHref(to);
  return target === null
    ? `${shownResult(to)} names an origin but is not a URL`
    : `${shownResult(target.protocol)} is a scheme this runtime does not navigate to`;
}

/**
 * A target naming the page's own origin (`http://localhost:3000/b?x=1`) as the path below `base`,
 * query and hash it names, as the history router reads them after its write: the memory router holds
 * a path, and the whole URL matches no route. Read against `at`, where the router is, since the
 * memory router's host page is elsewhere and the URL parser reads `http:b` as a relative `b`. Any
 * other target is kept as written.
 */
function ownOriginPath(to: string, at: string, base: string): string {
  const judgement = judged(to, base);
  if (judgement.disposition !== "route" || judgement.target === null) return to;
  const { pathname, search, hash } = new URL(to, location.origin + base + at);
  return writtenPath(pathBelow(base, pathname) ?? pathname) + search + hash;
}

/** A path that begins `//` written `/.//…`, as `resolveTarget` writes one, so it is not read as a host. */
function writtenPath(path: string): string {
  return (path.startsWith("//") ? "/." : "") + path;
}

function memorySource(initialPath = "/"): LocationSource {
  const entries: string[] = [normalizeLocation(initialPath)];
  let current = 0;
  const listeners = new Set<() => void>();
  return {
    at: () => splitPath(entries[current] ?? "/"),
    // Held as `location` holds the URL a target leads to, so `/.//a` is the path `//a`.
    push: (p) => {
      entries.splice(++current, entries.length, normalizeLocation(p));
    },
    replace: (p) => {
      entries[current] = normalizeLocation(p);
    },
    back: () => {
      if (current > 0) {
        current--;
        for (const l of listeners) l();
      }
    },
    entry: () => String(current),
    returnTo: (entry, settled) => {
      if (entry !== undefined) current = Number(entry);
      settled(entry !== undefined);
    },
    subscribe: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}

/** The route at `loc`, where an entry of `pattern` reads `params` off its path. */
function routeAt(loc: LocationLike, pattern: string, params: Record<string, string>): ParsedRoute {
  const given = new URLSearchParams(loc.search);
  return {
    path: loc.pathname || "/",
    pattern,
    params,
    query: Object.fromEntries(given),
    "query-all": Object.fromEntries([...given.keys()].map((k) => [k, given.getAll(k)])),
    hash: loc.hash ? someOf(loc.hash.slice(1)) : NONE,
  };
}

/** The `/404` route at a location. */
function notFound(loc: LocationLike): ParsedRoute {
  return routeAt(loc, "/404", {});
}

/** The route of a location no entry matches, at that location. */
function unmatched(routes: AppShape["routes"], loc: LocationLike): ParsedRoute {
  return { ...notFound(loc), pattern: unmatchedPattern(routes) };
}

function parseLocation(routes: AppShape["routes"], loc: LocationLike): ParsedRoute {
  const path = loc.pathname || "/";
  if (!routes) return routeAt(loc, path, {});
  for (const r of ranked(routes)) {
    if ("redirectTo" in r) continue;
    const m = matchPattern(r.pattern, path);
    if (m) {
      if (r.subRoutes && r.subRoutes.length > 0) {
        for (const sr of ranked(r.subRoutes)) {
          if ("redirectTo" in sr) continue;
          const cm = matchPattern(sr.pattern, path);
          if (cm) {
            const params = { ...m, ...cm };
            return { ...routeAt(loc, r.pattern, params), childPattern: sr.pattern };
          }
        }
        const bare = parentBare(r.pattern);
        // `matchPattern` matches nothing against `/404`, and neither does this default: under a
        // `/404/*` parent it would be the one way a sub-route at `/404` renders.
        if (bare !== null && bare !== "/404") {
          for (const sr of r.subRoutes) {
            if ("redirectTo" in sr) continue;
            if (sr.pattern === bare) {
              return { ...routeAt(loc, r.pattern, m), childPattern: sr.pattern };
            }
          }
        }
        return unmatched(routes, loc);
      }
      return routeAt(loc, r.pattern, m);
    }
  }
  return unmatched(routes, loc);
}

/** The pattern of the page that shows at `path`, where a redirect may lead on; the child's of a nested route. */
export function patternAt(routes: AppShape["routes"], path: string): string {
  const at = splitPath(normalizeLocation(path));
  const landed = findRedirect(routes, at);
  const route = parseLocation(routes, landed === null ? at : splitPath(normalizeLocation(landed)));
  return route.childPattern ?? route.pattern;
}

/** Strip the trailing `/*` from a wildcard pattern; returns null if absent. */
function parentBare(pattern: string): string | null {
  return pattern.endsWith("/*") ? pattern.slice(0, -2) || "/" : null;
}

/** A redirect does what a `navigate-replace` to its target would, so a redirected target is redirected again; the router replaces the URL once with where the chain lands, and `renderToString` serves that path. */
function findRedirect(routes: AppShape["routes"], loc: LocationLike): string | null {
  if (!routes) return null;
  return followRedirects(loc.pathname || "/", (path) => redirectStep(routes, path));
}

/** The limit browsers put on an HTTP redirect chain. */
const MAX_REDIRECTS = 20;

/**
 * Each step is taken from a target's path, as a `navigate-replace` to it would match it, and the
 * chain lands on the last target, query and hash included. It ends at the path `/404`, where the
 * router shows the not-found page. A chain that comes back to a path, runs past `MAX_REDIRECTS`,
 * or reaches a target on another origin, where no router of the app can land, is reported and
 * applies no redirect.
 */
export function followRedirects(
  start: string,
  step: (path: string) => string | null,
): string | null {
  const chain = [start];
  const paths = [splitPath(start).pathname];
  let next = step(paths[0] ?? "/");
  while (next !== null) {
    const path = splitPath(normalizeLocation(next)).pathname;
    const looped = paths.includes(path);
    const away = leavesOrigin(next);
    chain.push(next);
    paths.push(path);
    if (away || looped || chain.length > MAX_REDIRECTS + 1) {
      const what = away
        ? "redirect to another origin"
        : looped
          ? "redirect loop"
          : `more than ${MAX_REDIRECTS} redirects`;
      console.error(`[kumiki] ${what}: ${chain.join(" ->> ")} — stopped, no redirect applied`);
      return null;
    }
    next = path === "/404" ? null : step(path);
  }
  return chain.length > 1 ? (chain[chain.length - 1] ?? null) : null;
}

function redirectStep(routes: RouteList, path: string): string | null {
  const owner = firstMatch(routes, path);
  const entry =
    owner && !("redirectTo" in owner) && owner.subRoutes?.length
      ? firstMatch(owner.subRoutes, path)
      : owner;
  if (!entry || !("redirectTo" in entry)) return null;
  // Resolved against the path it redirects from, as `navigate-replace` from there would resolve it.
  return resolveTarget(landing(entry, path), path);
}

/** A segment is carried as the path has it, so the target's own match decodes it once, as it would the same URL asked for directly. A query or a hash the target writes is kept as written. */
function landing(r: RedirectEntry, path: string): string {
  const cut = r.redirectTo.search(/[?#]/);
  const to = cut === -1 ? r.redirectTo : r.redirectTo.slice(0, cut);
  const rest = cut === -1 ? "" : r.redirectTo.slice(cut);
  if (to === "") return rest;
  const segs = path.split("/").filter(Boolean);
  const bound = new Map<string, string>();
  for (const [i, p] of r.pattern.split("/").filter(Boolean).entries()) {
    if (p === "*") {
      bound.set(p, segs.slice(i).join("/"));
      break;
    }
    if (p.startsWith(":")) bound.set(p, segs[i] ?? "");
  }
  const out = to.split("/").flatMap((s) => {
    const v = bound.get(s);
    return v === undefined ? [s] : v === "" ? [] : [v];
  });
  return (out.join("/") || "/") + rest;
}

/** The entry of `list` that owns `path`: its first match in specificity order. */
function firstMatch(list: RouteList, path: string): RouteList[number] | null {
  for (const r of ranked(list)) if (matchPattern(r.pattern, path)) return r;
  return null;
}

type RouteList = NonNullable<AppShape["routes"]>;

/** A segment's rank in specificity order: static 0, parameter 1, wildcard 2. */
function segmentRank(seg: string | undefined): number {
  if (seg === undefined) return 0;
  return seg === "*" ? 2 : seg.startsWith(":") ? 1 : 0;
}

/** Negative when `a` is the more specific pattern, 0 on a tie. */
function compareSpecificity(a: string, b: string): number {
  const as = a.split("/").filter(Boolean);
  const bs = b.split("/").filter(Boolean);
  for (let i = 0; i < Math.max(as.length, bs.length); i++) {
    const d = segmentRank(as[i]) - segmentRank(bs[i]);
    if (d !== 0) return d;
    if (as[i] === "*") return 0;
  }
  return 0;
}

const rankedCache = new WeakMap<RouteList, RouteList>();

function ranked(list: RouteList): RouteList {
  let out = rankedCache.get(list);
  if (!out) {
    out = [...list].sort((a, b) => compareSpecificity(a.pattern, b.pattern));
    rankedCache.set(list, out);
  }
  return out;
}

function matchPattern(pattern: string, path: string): Record<string, string> | null {
  if (pattern === "/404") return null;
  const patSegs = pattern.split("/").filter(Boolean);
  const pathSegs = path.split("/").filter(Boolean);
  const params: Record<string, string> = {};
  // Wildcard `/*` matches everything from that point on.
  for (let i = 0; i < patSegs.length; i++) {
    const p = patSegs[i]!;
    if (p === "*") return params;
    const s = pathSegs[i];
    if (s === undefined) return null;
    if (p.startsWith(":")) {
      params[p.slice(1)] = decodeParam(s);
    } else if (p !== s && encodedSegment(p) !== s) {
      return null;
    }
  }
  if (pathSegs.length !== patSegs.length) return null;
  return params;
}

const encodedSegments = new Map<string, string>();

/** A static segment as the URL parser writes it in a path (`概要` as `%E6%A6%82%E8%A6%81`), never decoded. */
function encodedSegment(seg: string): string {
  let out = encodedSegments.get(seg);
  if (out === undefined) {
    out = new URL(`/${seg}`, BASE_ORIGIN).pathname.slice(1);
    encodedSegments.set(seg, out);
  }
  return out;
}

// A path is user input, so an escape that does not decode is kept as written rather than thrown.
function decodeParam(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** A target, and what is put into it: `params` where it names them, and `query` after it. */
type TargetInput = {
  path: string;
  params?: Record<string, string>;
  query?: Keyed<string>;
};

/** What `navigate` and `navigate-replace` are handed. */
type NavInput = TargetInput & { external?: boolean };

/** Where `x` leads: the path as written, and why it leads nowhere, where a param is no segment's name. */
function builtTarget({ path, params = {}, query }: TargetInput): LinkTarget {
  const fill = (part: string): string => {
    let p = fillNames(part, params);
    for (const [k, v] of Object.entries(params)) p = p.replace(`:${k}`, percentEncoded(v));
    return p;
  };
  const refused = filledWithDots(path, fill);
  if (refused !== undefined) return { to: path, refused };
  return { to: withQuery(filledTemplate(path, fill), query) };
}

/** Where `link(to=, params=, query=)` leads: the target `navigate` goes to with the same three. */
export function linkTarget(
  to: string,
  params: Record<string, string>,
  query: Keyed<string>,
): LinkTarget {
  return builtTarget({ path: to, params, query });
}

/**
 * What tells `target` from this app: its scheme where it has no origin (`mailto:`), and its path
 * too where it has the page's.
 */
function placeOf(target: URL): string {
  if (target.origin === "null") return target.protocol;
  return onPageOrigin(target) ? target.origin + target.pathname : target.origin;
}

/**
 * The router serves a target on the page's origin, below the app's base path. Another is left to
 * the browser only where `external` says so, since a reducer may have computed it from what a
 * visitor sent: the document navigates there, `navigate` as `location.assign` and
 * `navigate-replace` as `location.replace` do. A scheme no link is followed to either is refused
 * with or without it.
 * A refusal is the effect's `err`.
 */
function go(app: AppShape, nav: NavContext, x: NavInput, replace: boolean): Promise<void> | void {
  const { to: path, refused } = builtTarget(x);
  if (refused !== undefined) throw new Error(refused);
  const judgement = judged(path, basePath((app as MountedApp)._base));
  if (judgement.disposition === "route") return nav.navigate(path, replace);
  if (judgement.disposition === "unsafe") throw new Error(refusal(path));
  if (x.external !== true) {
    throw new Error(
      `${shownResult(placeOf(judgement.target))} is outside this app; add external: true to follow it`,
    );
  }
  if (replace) location.replace(path);
  else location.assign(path);
}

function installNavEffects(app: AppShape, nav: NavContext): void {
  const effects: BuiltinEffects = app.effects;
  effects.navigate = {
    name: "navigate",
    cap: "nav.push",
    invoke: overridableInvoke("nav.push", async (input) => {
      await go(app, nav, input as NavInput, false);
      return { kind: "ok", value: null };
    }),
  };
  effects["navigate-replace"] = {
    name: "navigate-replace",
    cap: "nav.replace",
    invoke: overridableInvoke("nav.replace", async (input) => {
      await go(app, nav, input as NavInput, true);
      return { kind: "ok", value: null };
    }),
  };
  effects["navigate-back"] = {
    name: "navigate-back",
    cap: "nav.back",
    invoke: overridableInvoke("nav.back", async () => {
      await nav.back();
      return { kind: "ok", value: null };
    }),
  };
  effects["scroll-to"] = {
    name: "scroll-to",
    cap: "",
    invoke: overridableInvoke("", async (input) => {
      const xy = input as { x?: number; y?: number };
      const x = typeof xy?.x === "number" ? xy.x : 0;
      const y = typeof xy?.y === "number" ? xy.y : 0;
      if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
        window.scrollTo(x, y);
      }
      return { kind: "ok", value: null };
    }),
  };
}

/** The route's URL as the router takes it back: to this route, under either router. */
function href({ path, "query-all": query, hash }: ParsedRoute): string {
  const search = formEncoded(query);
  return writtenPath(path) + (search && `?${search}`) + (hash._tag === "Some" ? `#${hash._0}` : "");
}

/** The element is looked up in the root the app is mounted in, by the hash as written and then percent-decoded. */
function jump(from: ParsedRoute, to: ParsedRoute, root: Node): (() => void) | undefined {
  if (to.hash._tag !== "Some") return undefined;
  if (href({ ...from, hash: NONE }) !== href({ ...to, hash: NONE })) return undefined;
  const id = to.hash._0;
  return () => {
    const scope = root.getRootNode() as Partial<Pick<Document, "getElementById">>;
    const el = scope.getElementById?.(id) ?? scope.getElementById?.(decodeParam(id));
    if (!el) return;
    el.scrollIntoView();
    goOnFrom(el);
  };
}

/** The routing module surface consumed by `mountCore` (see core `RoutingImpl`). */
export const routing: RoutingImpl = {
  createRouter(mode, initialPath, baseWritten, routes) {
    const base = basePath(baseWritten);
    const source = mode === "memory" ? memorySource(initialPath) : historySource(base);
    // Where the page shown is: outside the base the app has no location, and stays on that page.
    let shown = splitPath("/");
    const resolved = (path: string): string => {
      const { pathname, search, hash } = source.at() ?? shown;
      const at = pathname + search + hash;
      return resolveTarget(ownOriginPath(path, at, base), at);
    };
    const written =
      (write: (path: string) => void) =>
      (path: string): void => {
        write(resolved(path));
        shown = source.at() ?? shown;
      };
    return {
      read: () => {
        const at = source.at();
        if (at === null && !isOnePage(routes)) throw outsideBase(base, location.pathname);
        shown = at ?? splitPath("/");
        return shown;
      },
      locate: (path) => splitPath(normalizeLocation(resolved(path))),
      push: written(source.push),
      replace: written(source.replace),
      back: source.back,
      entry: source.entry,
      returnTo: source.returnTo,
      // A page outside the base is not the app's to show: what put the browser there shows it.
      subscribe: (cb) =>
        source.subscribe(() => {
          if (source.at() !== null) cb();
        }),
    };
  },
  parseLocation,
  notFound,
  matchPattern,
  findRedirect,
  href,
  isAt: (routes, route, path) => href(route) === href(parseLocation(routes, splitPath(path))),
  jump,
  installNavEffects,
};
