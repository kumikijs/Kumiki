import type { Connect } from "vite";

/** Whether a request is a page load, by the method and `Accept` test Vite's HTML fallback applies. */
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

const isUndecodablePageLoad = (req: Connect.IncomingMessage): boolean =>
  isNavigation(req) && !decodes(req.url ?? "/");

/** Vite's HTML fallback skips its SPA rewrite when the path does not decode. */
const rewriteUndecodable: Connect.NextHandleFunction = (req, _res, next) => {
  if (isUndecodablePageLoad(req)) req.url = "/index.html";
  next();
};

/** Before Vite 7.1.8, decoding such a path throws, so the page load arrives as an error. */
const rewriteUndecodableAfterError: Connect.ErrorHandleFunction = (err, req, _res, next) => {
  if (!(err instanceof URIError && isUndecodablePageLoad(req))) return next(err);
  req.url = "/index.html";
  next();
};

export function undecodablePathFallback(server: {
  config: { appType?: string };
  middlewares: Connect.Server;
}): (() => void) | undefined {
  if (server.config.appType !== "spa") return;
  return () => {
    server.middlewares.use(rewriteUndecodable);
    server.middlewares.use(rewriteUndecodableAfterError);
  };
}
