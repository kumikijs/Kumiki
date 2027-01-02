import { describe, expect, it } from "vitest";
import { appPages } from "../src/app-pages.ts";
import type { AppShape } from "../src/core/types.ts";

const tile = () => null as never;
const page = (pattern: string) => ({ pattern, tile });
type Routes = NonNullable<AppShape["routes"]>;

describe("appPages", () => {
  it.each<[string, Routes | undefined, { pattern: string; path?: string }[]]>([
    ["an app with no routes", undefined, [{ pattern: "/", path: "/" }]],
    [
      "a route with a parameter, which has no path of its own",
      [page("/"), page("/todos/:id")],
      [{ pattern: "/", path: "/" }, { pattern: "/todos/:id" }],
    ],
    [
      "a redirect, which is no page",
      [page("/"), { pattern: "/old", redirectTo: "/" }],
      [{ pattern: "/", path: "/" }],
    ],
    [
      "a route for the rest of the paths",
      [page("/"), page("/*")],
      [
        { pattern: "/", path: "/" },
        { pattern: "/*", path: "/smoke" },
      ],
    ],
    [
      "a route for the rest of the paths where a shorter one takes the first tried",
      [page("/files/*"), page("/files")],
      [
        { pattern: "/files/*", path: "/files/smoke" },
        { pattern: "/files", path: "/files" },
      ],
    ],
    [
      "a layout, whose pages are its sub-routes",
      [
        {
          ...page("/app/*"),
          subRoutes: [
            page("/app/home"),
            page("/app/:id"),
            { pattern: "/app", redirectTo: "/app/home" },
          ],
        },
      ],
      [{ pattern: "/app/home", path: "/app/home" }, { pattern: "/app/:id" }],
    ],
  ])("lists %s", (_, routes, pages) => {
    expect(appPages(routes)).toEqual(pages);
  });
});
