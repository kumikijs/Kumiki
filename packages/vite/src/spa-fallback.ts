import type { Connect } from "vite";

/** Whether a request is a page load, by the same test Vite's HTML fallback applies. */
function isNavigation(req: Connect.IncomingMessage): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const accept = req.headers.accept;
  return !accept || accept.includes("text/html") || accept.includes("*/*");
}

function decodes(url: string): boolean {
  try {
    decodeURIComponent(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Serves a single-page app's entry for a page load whose path does not decode (`/items/100%`).
 * Vite's HTML fallback decodes the path to look for an `.html` file and, when that throws, passes
 * the request on without its SPA rewrite, so the server answers 404 for a path the router renders.
 * Installed after that fallback, this sees a page load's URL only when the fallback left it as it
 * came, with any `base` already removed; every other page load it has already rewritten to a file.
 */
export const serveEntryForUndecodablePath: Connect.NextHandleFunction = (req, _res, next) => {
  if (isNavigation(req) && !decodes(req.url ?? "/")) req.url = "/index.html";
  next();
};
