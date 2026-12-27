// In the runtime so the router that follows a redirect and the checker that reports one read its
// target the same way. A subpath of its own, so the compiler does not evaluate the whole runtime
// to reach it.

import type { AppShape } from "./core.ts";

/** A router location has no origin of its own, and `.invalid` (RFC 2606) is one no real target can name. */
export const BASE_ORIGIN = "http://router.invalid";

/**
 * `target` as the URL parser starts reading it: without the tabs and newlines it drops anywhere,
 * or the controls and spaces it drops in front.
 */
function asParsed(target: string): string {
  // As the parser takes any value: as the string it converts to, so a node built without a `to`
  // still names the path `undefined`.
  const t = String(target).replace(/[\t\n\r]/g, "");
  let i = 0;
  while (i < t.length && t.charCodeAt(i) <= 0x20) i++;
  return t.slice(i);
}

/**
 * Whether the URL parser reads a scheme at the start of `target`. Asked of the string, since the
 * parser reads `http:b` as a path against an `http:` base like `BASE_ORIGIN`, and as a host
 * against an `https:` page.
 */
function namesScheme(target: string): boolean {
  return /^[a-z][a-z\d+.-]*:/i.test(asParsed(target));
}

/**
 * `to` resolved against `at`, a path with its query and hash, and written as the URL parser writes
 * it, percent-encoded as `location` is. A target that names an origin of its own (`https://…`,
 * `//host`, `mailto:`, `http:b`) or that the parser cannot read (`//[`) is left as written:
 * resolving it would drop that origin. A path that begins `//` is written `/.//…`, which a
 * router reading it as a URL again still takes for that path, not for a host.
 */
export function resolveTarget(to: string, at: string): string {
  if (namesScheme(to)) return to;
  try {
    const url = new URL(to, BASE_ORIGIN + at);
    if (url.origin === BASE_ORIGIN) {
      const dot = url.pathname.startsWith("//") ? "/." : "";
      return dot + url.pathname + url.search + url.hash;
    }
  } catch {
    // Names a host the parser cannot read (`//[`).
  }
  return to;
}

/**
 * Whether `target`, read as a URL against this app's location, names an origin of its own: a
 * scheme, whichever the app is served on, or a host, the ones the URL parser cannot read
 * (`http://[`, `//[`) included. Every path `resolveTarget` resolves stays on this origin.
 */
export function leavesOrigin(target: string): boolean {
  if (namesScheme(target)) return true;
  try {
    return new URL(target, `${BASE_ORIGIN}/`).origin !== BASE_ORIGIN;
  } catch {
    return true;
  }
}

/**
 * Whether `history` can take `target` on `page`: a URL on the page's origin, under its scheme. An
 * opaque origin, as a sandboxed frame's is, is no target's own, and a `blob:` URL is not the page's
 * though it carries the page's origin.
 */
export function onOriginOf(page: Pick<URL, "origin" | "protocol">, target: URL): boolean {
  if (target.origin === "null") return false;
  return target.origin === page.origin && target.protocol === page.protocol;
}

/**
 * `path`, built from a template that names a path, written so the URL parser still reads a path
 * where an empty parameter has left it naming an origin: `//evil.com` as `/.//evil.com`, as
 * `resolveTarget` writes a path that begins `//`, and `https:x` as `./https:x`.
 */
export function keptAPath(path: string): string {
  if (!leavesOrigin(path)) return path;
  const t = asParsed(path);
  return (t[0] === "/" || t[0] === "\\" ? "/." : "./") + t;
}

/**
 * The base path `base` names, as `location` spells it and without the slash at its end, so a path of
 * the app follows it: `""` for the root of the origin. A relative base (`./`) names no path, and a
 * URL naming an origin says where a CDN has the assets and not where the page is, so both are the root.
 */
export function basePath(base = "/"): string {
  if (base === "/" || leavesOrigin(base)) return "";
  return new URL(base, BASE_ORIGIN).pathname.replace(/\/+$/, "");
}

/** The app's own path at `pathname`, a path of the origin, or `null` for one outside `base`. */
export function pathBelow(base: string, pathname: string): string | null {
  // At the root nothing is outside, not even the `srcdoc` that an `about:srcdoc` page is at.
  if (base === "") return pathname;
  if (pathname === base) return "/";
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : null;
}

/**
 * Whether `routes` are one page at every path, its `/404` page included, as the compiler writes them
 * for an app with nothing that moves between pages. No path is outside the base of such an app: a
 * page of someone else's embeds it.
 */
export function isOnePage(routes: AppShape["routes"]): boolean {
  return new Set(routes?.map((r) => ("tile" in r ? r.tile : r))).size === 1;
}

/** What is wrong with `pathname` being where an app served under `base` is. */
export function outsideBase(base: string, pathname: string): Error {
  return new Error(
    `${JSON.stringify(pathname)} is outside ${JSON.stringify(`${base}/`)}, the base path of this app`,
  );
}

/**
 * `to` as the browser is to read it on a page of an app served under `base`. Only a path is below
 * the base: a target that names an origin says where it leads, and the browser resolves a relative
 * one against the page, which is below it already.
 */
export function underBase(base: string, to: string): string {
  if (base === "" || leavesOrigin(to) || !/^[/\\]/.test(asParsed(to))) return to;
  return base + resolveTarget(to, "/");
}
