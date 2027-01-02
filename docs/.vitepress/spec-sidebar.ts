import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DefaultTheme } from "vitepress";

/** The chapters of the spec, each the directory of its pages and its name. */
export type Chapters = Readonly<Record<string, string>>;

/** A page's first heading, as text. */
const titleOf = (source: string): string =>
  (/^# +(.+?)(?: *\{#[^}]*\})? *$/m.exec(source)?.[1] ?? "").replaceAll("`", "");

/**
 * The sidebar of a spec: a group for each chapter, in the order given, with the chapter's pages in
 * the order their titles number them. `dir` is the spec's directory, and `base` the path it is
 * served under.
 */
export function specSidebar(
  dir: string,
  base: string,
  chapters: Chapters,
): DefaultTheme.SidebarItem[] {
  const { compare } = new Intl.Collator("en", { numeric: true });
  return Object.entries(chapters).map(([chapter, text], i) => ({
    text: `${i + 1}. ${text}`,
    collapsed: true,
    items: readdirSync(join(dir, chapter))
      .filter((file) => file.endsWith(".md"))
      .map((file) => ({
        text: titleOf(readFileSync(join(dir, chapter, file), "utf8")),
        link: `${base}${chapter}/${file.slice(0, -".md".length)}`,
      }))
      .sort((a, b) => compare(a.text, b.text)),
  }));
}
