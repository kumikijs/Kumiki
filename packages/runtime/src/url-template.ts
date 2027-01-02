// How a request's url, a link's target and a navigation's are built and read. An entry of its own, so
// a build with none of them leaves it out. It imports nothing, since the compiler reaches it through
// `route-target.ts` and would evaluate the whole runtime with it.

/** A router location has no origin of its own, and `.invalid` (RFC 2606) is one no real target can name. */
export const BASE_ORIGIN = "http://router.invalid";

/**
 * `target` as the URL parser reads it: without the tabs and newlines it drops anywhere, or the
 * controls and spaces it drops at either end.
 */
export function asParsed(target: string): string {
  // As the parser takes any value: as the string it converts to, so a node built without a `to`
  // still names the path `undefined`.
  const t = String(target).replace(/[\t\n\r]/g, "");
  let from = 0;
  let to = t.length;
  while (from < to && t.charCodeAt(from) <= 0x20) from++;
  while (to > from && t.charCodeAt(to - 1) <= 0x20) to--;
  return t.slice(from, to);
}

/**
 * Whether the URL parser reads a scheme at the start of `target`. Asked of the string, since the
 * parser reads `http:b` as a path against an `http:` base like `BASE_ORIGIN`, and as a host
 * against an `https:` page.
 */
export function namesScheme(target: string): boolean {
  return /^[a-z][a-z\d+.-]*:/i.test(asParsed(target));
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
 * `path`, built from a template that names a path, written so the URL parser still reads a path
 * where an empty parameter has left it naming an origin: `//evil.com` as `/.//evil.com`, as
 * `resolveTarget` writes a path that begins `//`, and `https:x` as `./https:x`.
 */
function keptAPath(path: string): string {
  if (!leavesOrigin(path)) return path;
  const t = asParsed(path);
  return (t[0] === "/" || t[0] === "\\" ? "/." : "./") + t;
}

/** The segments of the path of `url`, as the URL parser parts them. */
export function pathSegments(url: string): string[] {
  const [path = ""] = asParsed(url).split(/[?#]/, 1);
  return path.split(/[/\\]/);
}

/** `segment` with a dot the URL parser reads as one, `%2e`, written as one. */
export function plainDots(segment: string): string {
  return segment.replace(/%2e/gi, ".");
}

/**
 * `template` filled by `fill`, which puts encoded values into it. A template that names a path
 * leads to one whatever the values are, also where an empty one leaves `//` in front.
 */
export function filledTemplate(template: string, fill: (part: string) => string): string {
  const url = fill(template);
  return leavesOrigin(template) ? url : keptAPath(url);
}

/**
 * Why `template` filled by `fill` leads elsewhere than it says, or nothing where it does not. No
 * encoding makes `.` or `..` a name: the URL parser drops a segment that is one, the second
 * together with the segment before it.
 */
export function filledWithDots(
  template: string,
  fill: (part: string) => string,
): string | undefined {
  for (const written of pathSegments(template)) {
    const filled = fill(written);
    const read = plainDots(filled);
    if (filled !== written && (read === "." || read === "..")) {
      return `${written} is "${read}", which names no path segment`;
    }
  }
  return undefined;
}

/** What a request or a target says under each key: one value, or a list of as many as it holds. */
export type Keyed<T> = Record<string, T | readonly T[]>;

/** Each key of `keyed` with each of its values, in the order they are given. */
export function keyedValues<T>(keyed: Keyed<T>): [key: string, value: T][] {
  return Object.entries(keyed).flatMap(([key, held]): [string, T][] =>
    Array.isArray(held) ? held.map((value) => [key, value]) : [[key, held as T]],
  );
}

/** `keyed` as a query string or a form body holds it. */
export const formEncoded = (keyed: Keyed<string>): string =>
  new URLSearchParams(keyedValues(keyed)).toString();

/**
 * `url` with `query` after the query string it already has, in front of its fragment. An http
 * server reads a `+` as a space; what opens a `mailto:` or an `sms:` takes it as written.
 */
export function withQuery(url: string, query: Keyed<string> = {}): string {
  const form = formEncoded(query);
  if (!form) return url;
  const http = !namesScheme(url) || /^https?:/i.test(asParsed(url));
  const qs = http ? form : form.replaceAll("+", "%20");
  const hash = url.indexOf("#");
  const path = hash < 0 ? url : url.slice(0, hash);
  const fragment = hash < 0 ? "" : url.slice(hash);
  const sep = !path.includes("?") ? "?" : path.endsWith("?") || path.endsWith("&") ? "" : "&";
  return path + sep + qs + fragment;
}
