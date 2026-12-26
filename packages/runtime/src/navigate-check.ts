import { leavesOrigin, onOriginOf } from "./route-target.ts";

/**
 * Why a `{navigate}` step's target is no place in the app `page` shows, or nothing when it is one.
 * A target naming the page's own origin is one, as it is for the router.
 */
export function navigateFault(to: string, page: URL | Location): string | undefined {
  if (!leavesOrigin(to)) return undefined;
  try {
    if (onOriginOf(page, new URL(to, page.href))) return undefined;
  } catch {
    // Names a host the parser cannot read (`http://[`).
  }
  return `"${to}" leaves the app — navigate takes a path of it`;
}
