import type { AppShape } from "./core/types.ts";
import { patternAt } from "./router.ts";

/** A page of an app by the pattern of its route, and a path it is at where its pattern needs none given. */
export type AppPage = { pattern: string; path?: string };

/** What a `*` stands for where nothing in its place leads to another page. */
const REST = ["", "/smoke", "/smoke/smoke"];

/** The pages of an app, in the order its routes are written; a redirect is none. */
export function appPages(routes: AppShape["routes"]): AppPage[] {
  if (!routes) return [{ pattern: "/", path: "/" }];
  const patterns = routes.flatMap((route) => {
    if ("redirectTo" in route) return [];
    const children = route.subRoutes?.flatMap((r) => ("redirectTo" in r ? [] : [r.pattern]));
    return children?.length ? children : [route.pattern];
  });
  return [...new Set(patterns)].map((pattern) => {
    if (pattern.split("/").some((segment) => segment.startsWith(":"))) return { pattern };
    if (!pattern.endsWith("/*")) return { pattern, path: pattern };
    const above = pattern.slice(0, -"/*".length);
    const path = REST.map((rest) => above + rest || "/").find(
      (p) => patternAt(routes, p) === pattern,
    );
    return path === undefined ? { pattern } : { pattern, path };
  });
}
