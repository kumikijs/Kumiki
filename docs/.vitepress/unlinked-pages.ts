import type { DefaultTheme, LocaleConfig } from "vitepress";

/** The links a nav or a sidebar item holds, its own and those of the items below it. */
type Entry = { link?: string; items?: readonly Entry[] };

const linksIn = (entries: readonly Entry[]): string[] =>
  entries.flatMap(({ link, items = [] }) => [...(link ? [link] : []), ...linksIn(items)]);

/** The groups of every sidebar, whether the theme has one for all its pages or one for each path. */
function sidebarEntries(sidebar: DefaultTheme.Config["sidebar"]): Entry[] {
  if (sidebar === undefined) return [];
  if (Array.isArray(sidebar)) return sidebar;
  return Object.values(sidebar).flatMap((of) => (Array.isArray(of) ? of : of.items));
}

/** The path a page is served at: `guide/index.md` at `/guide/`, and any other without its `.md`. */
const servedAt = (page: string) =>
  `/${page.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "")}`;

/**
 * The pages that no nav and no sidebar links to, so that a reader finds them only by search. The
 * home page of a locale is what its site opens on.
 */
export function unlinkedPages(
  locales: LocaleConfig<DefaultTheme.Config>,
  pages: readonly string[],
): string[] {
  const linked = new Set(
    Object.entries(locales).flatMap(([key, { themeConfig }]) => [
      key === "root" ? "/" : `/${key}/`,
      ...linksIn([
        ...((themeConfig?.nav ?? []) as Entry[]),
        ...sidebarEntries(themeConfig?.sidebar),
      ]),
    ]),
  );
  return pages.filter((page) => !linked.has(servedAt(page)));
}
