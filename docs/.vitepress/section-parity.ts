import type { MarkdownRenderer } from "vitepress";
import { specDirs, type Token } from "./spec-index";

/** What a section holds besides prose, which two languages hold in the same number. */
type Counts = { "lines of code": number; "table rows": number; "list items": number };

type Section = { id: string; level: string; counts: Counts; differs: boolean };

/** Written in a section, with the reason, where one locale is to hold more or less of something. */
const DIFFERS = /<!-- differs: \S.*?-->/;

/** The sections of a page, in order, each up to its next heading. */
function sections(md: MarkdownRenderer, source: string): Section[] {
  const found: Section[] = [];
  for (const token of md.parse(source, {}) as Token[]) {
    if (token.type === "heading_open") {
      found.push({
        id: token.attrGet("id") ?? "",
        level: token.tag,
        counts: { "lines of code": 0, "table rows": 0, "list items": 0 },
        differs: false,
      });
    }
    const section = found.at(-1);
    if (!section) continue;
    if (token.type === "fence") {
      section.counts["lines of code"] += token.content.trimEnd().split("\n").length;
    } else if (token.type === "tr_open") section.counts["table rows"]++;
    else if (token.type === "list_item_open") section.counts["list items"]++;
    else if (token.type === "html_block") section.differs ||= DIFFERS.test(token.content);
  }
  return found;
}

/** What keeps two tracks of one page from having the same sections, each holding the same. */
function pageProblems(from: string, a: Section[], to: string, b: Section[]): string[] {
  const lacks = (page: string, there: Section[], other: string, here: Section[]) => {
    const missing = here.filter((s) => !there.some((t) => t.id === s.id)).map((s) => `#${s.id}`);
    return missing.length > 0 ? [`${page} lacks ${missing.join(", ")}, which ${other} has`] : [];
  };
  const missing = [...lacks(to, b, from, a), ...lacks(from, a, to, b)];
  if (missing.length > 0) return missing;
  const at = a.findIndex((s, i) => s.id !== b[i]?.id);
  if (at >= 0) return [`${to} has #${b[at]?.id} where ${from} has #${a[at]?.id}`];
  return a.flatMap((section, i) => {
    const other = b[i];
    if (!other) return [];
    const { id, level, counts } = section;
    const problems =
      level === other.level
        ? []
        : [`#${id} is an ${level} in ${from} and an ${other.level} in ${to}`];
    if (section.differs || other.differs) return problems;
    for (const what of Object.keys(counts) as (keyof Counts)[]) {
      const [here, there] = [counts[what], other.counts[what]];
      if (here !== there)
        problems.push(`#${id} has ${here} ${what} in ${from} and ${there} in ${to}`);
    }
    return problems;
  });
}

/**
 * Every locale's spec has the pages the root locale's has, and each page the same sections, by
 * their ids, at the same levels and in the same order, with as many lines of code, table rows and
 * list items in each. `pages` are the site's pages, and `read` answers a page's source by its path
 * under the site.
 */
export function sectionParityProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  const [root = "spec", ...others] = specDirs(locales);
  const names = (dir: string) =>
    pages.filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1));
  return others.flatMap((dir) => {
    const [there, here] = [names(root), names(dir)];
    return [...new Set([...there, ...here])].flatMap((name) => {
      const [from, to] = [`${root}/${name}`, `${dir}/${name}`];
      if (!here.includes(name)) return [`${to} does not exist, and ${from} does`];
      if (!there.includes(name)) return [`${from} does not exist, and ${to} does`];
      return pageProblems(from, sections(md, read(from)), to, sections(md, read(to)));
    });
  });
}
