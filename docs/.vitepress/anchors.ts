import { posix } from "node:path";
import type { MarkdownRenderer } from "vitepress";
import type { Token } from "./spec-index";

/** The ids of a page: those of its headings, and those its HTML writes. */
function idsIn(tokens: readonly Token[]): Set<string> {
  const ids = new Set<string>();
  for (const token of tokens) {
    const id = token.type === "heading_open" ? token.attrGet("id") : null;
    if (id !== null) ids.add(id);
    for (const html of [token, ...(token.children ?? [])]) {
      if (!html.type.startsWith("html_")) continue;
      for (const [, named = ""] of html.content.matchAll(/\sid="([^"]+)"/g)) ids.add(named);
    }
  }
  return ids;
}

/** The page a link leads to, and the id in it, or undefined when it leads to none of the site's. */
function targetOf(page: string, href: string): { to: string; id: string } | undefined {
  if (/^[a-z][a-z+.-]*:|^\/\//i.test(href)) return undefined;
  const [path = "", id] = href.split("#");
  if (!id) return undefined;
  const at = path.startsWith("/") ? path.slice(1) : posix.join(posix.dirname(page), path);
  const to = path === "" ? page : at === "" || at.endsWith("/") ? `${at}index.md` : at;
  return { to: to.endsWith(".md") ? to : `${to.replace(/\.html$/, "")}.md`, id };
}

/**
 * Each link of the pages to a section that its page does not have. VitePress fails the build for a
 * link to no page, and passes one to no section.
 */
export function anchorProblems(
  md: MarkdownRenderer,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  const parsed = new Map(pages.map((page) => [page, md.parse(read(page), {})]));
  const ids = new Map([...parsed].map(([page, tokens]) => [page, idsIn(tokens)]));
  return [...parsed].flatMap(([page, tokens]) => {
    let line = 0;
    return tokens.flatMap((token) => {
      line = token.map?.[0] ?? line;
      return (token.children ?? []).flatMap((child) => {
        const href = child.type === "link_open" ? child.attrGet("href") : null;
        const target = href === null ? undefined : targetOf(page, md.normalizeLinkText(href));
        const there = target && ids.get(target.to);
        return there === undefined || there.has(target?.id ?? "")
          ? []
          : [`${page}:${line + 1}: ${target?.to} has no section #${target?.id}`];
      });
    });
  });
}
