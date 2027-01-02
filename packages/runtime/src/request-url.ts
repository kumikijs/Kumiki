import { fillNames, shownResult } from "./core.ts";
import {
  filledTemplate,
  filledWithDots,
  type Keyed,
  pathSegments,
  plainDots,
  withQuery,
} from "./url-template.ts";

/** The part of an HTTP effect's request that names what is asked for. */
export type RequestTarget = {
  url?: string;
  params?: Record<string, string>;
  query?: Keyed<string>;
};

/**
 * The URL the built-in handler fetches for a request under the base-url `base`, for a host provider
 * that sends the request itself. Each `{name}` of `url` is filled from `params`, encoded as the one
 * path segment or query value it is written in.
 *
 * Throws where the handler refuses the request: a `..` segment takes the one before it out of the
 * path, so it leads to a path the program did not write.
 */
export function requestUrl(request: RequestTarget, base = ""): string {
  // A request whose type the checker does not know can hold any value here.
  const template = String(request.url ?? "");
  const fill = (part: string): string => fillNames(part, request.params ?? {});
  const refused = filledWithDots(template, fill);
  if (refused !== undefined) throw new Error(refused);
  const joined = joinBase(base, filledTemplate(template, fill));
  if (climbs(joined)) throw new Error(`${shownResult(joined)} climbs out of a path with ".."`);
  return withQuery(joined, request.query ?? {});
}

/** Whether a `..` segment follows one that `url` names, its host or root included, as none does in `../a`. */
function climbs(url: string): boolean {
  const segments = pathSegments(url).map(plainDots);
  const first = segments.findIndex((s) => s !== "." && s !== "..");
  return first >= 0 && segments.includes("..", first);
}

const ABSOLUTE_URL = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/)/;

// The base is a prefix, not a URL to resolve against: `new URL("/users", base)`
// would drop the base's own path.
function joinBase(base: string, url: string): string {
  if (/[?#]/.test(base) || url === "" || url.startsWith("?") || url.startsWith("#")) {
    return base + url;
  }
  if (!base || ABSOLUTE_URL.test(url)) return url;
  const trimmed = base.replace(/\/+$/, "");
  return url.startsWith("/") ? trimmed + url : `${trimmed}/${url}`;
}
