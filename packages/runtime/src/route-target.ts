// In the runtime so the router that follows a redirect and the checker that reports one read its
// target the same way. A subpath of its own, so the compiler does not evaluate the whole runtime
// to reach it.

import type { AppShape } from "./core.ts";
import { asParsed, BASE_ORIGIN, leavesOrigin, namesScheme } from "./url-template.ts";

export { BASE_ORIGIN, leavesOrigin };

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
 * Whether `history` can take `target` on `page`: a URL on the page's origin, under its scheme. An
 * opaque origin, as a sandboxed frame's is, is no target's own, and a `blob:` URL is not the page's
 * though it carries the page's origin.
 */
export function onOriginOf(page: Pick<URL, "origin" | "protocol">, target: URL): boolean {
  if (target.origin === "null") return false;
  return target.origin === page.origin && target.protocol === page.protocol;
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
