// In the runtime so the router that follows a redirect and the checker that reports one read its
// target the same way. A subpath of its own, so the compiler does not evaluate the whole runtime
// to reach it.

/** A router location has no origin of its own, and `.invalid` (RFC 2606) is one no real target can name. */
export const BASE_ORIGIN = "http://router.invalid";

/**
 * Whether the URL parser reads a scheme at the start of `target`, once it has dropped the tabs and
 * newlines it drops anywhere and the controls and spaces it drops in front. Asked of the string,
 * since the parser reads `http:b` as a path against an `http:` base like `BASE_ORIGIN`, and as a
 * host against an `https:` page.
 */
function namesScheme(target: string): boolean {
  // As the parser takes any value: as the string it converts to, so a node built without a `to`
  // still names the path `undefined`.
  const t = String(target).replace(/[\t\n\r]/g, "");
  let i = 0;
  while (i < t.length && t.charCodeAt(i) <= 0x20) i++;
  return /^[a-z][a-z\d+.-]*:/i.test(t.slice(i));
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
