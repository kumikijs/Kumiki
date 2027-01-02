import type { DefaultTheme, LocaleConfig } from "vitepress";

/** A file of the built site, by its path under the site. */
export type SiteFile = { path: string; text: string };

const pageOf = (link: string): string => `${link.replace(/^\//, "").replace(/\/$/, "/index")}.md`;

/** The pages a sidebar group lists, in order, with the headings of the groups inside it left out. */
function pagesIn(items: readonly DefaultTheme.SidebarItem[]): { text: string; page: string }[] {
  return items.flatMap(({ text = "", link, items: inner = [] }) => [
    ...(link ? [{ text, page: pageOf(link) }] : []),
    ...pagesIn(inner),
  ]);
}

/**
 * What a reader that takes text in place of a page finds on the site: the Markdown of each page a
 * sidebar lists, beside the page, and for each locale an `llms.txt` that lists them. `site` is the
 * address the site is served at.
 */
export function llmsFiles(
  title: string,
  site: string,
  locales: LocaleConfig<DefaultTheme.Config>,
  pages: readonly string[],
  read: (page: string) => string,
): SiteFile[] {
  return Object.entries(locales).flatMap(([key, { description = "", themeConfig }]) => {
    const sidebar = themeConfig?.sidebar ?? {};
    const groups = (Array.isArray(sidebar) ? [sidebar] : Object.values(sidebar))
      .flatMap((of) => (Array.isArray(of) ? of : of.items))
      .map((group) => ({
        text: group.text ?? "",
        listed: pagesIn([group]).filter(({ page }) => pages.includes(page)),
      }));
    const index = [
      `# ${title}`,
      `> ${description}`,
      ...groups.map(({ text, listed }) =>
        [`## ${text}`, "", ...listed.map((p) => `- [${p.text}](${site}/${p.page})`)].join("\n"),
      ),
    ];
    return [
      { path: key === "root" ? "llms.txt" : `${key}/llms.txt`, text: `${index.join("\n\n")}\n` },
      ...new Set(groups.flatMap(({ listed }) => listed.map(({ page }) => page))),
    ].map((file) => (typeof file === "string" ? { path: file, text: read(file) } : file));
  });
}
