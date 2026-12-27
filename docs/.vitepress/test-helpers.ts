import { createMarkdownRenderer, type MarkdownRenderer } from "vitepress";
import { beforeAll } from "vitest";

/** A site of these page sources, read by each page's path under it as the build reads a page. */
export const site =
  (pages: Record<string, string>) =>
  (page: string): string => {
    const source = pages[page];
    if (source === undefined) throw new Error(`no page ${page}`);
    return source;
  };

/** The markdown renderer the build parses pages with, made once before the file's tests. */
export function renderer(): () => MarkdownRenderer {
  let md: MarkdownRenderer | undefined;
  beforeAll(async () => {
    md = await createMarkdownRenderer(import.meta.dirname);
  });
  return () => {
    if (md === undefined) throw new Error("the renderer is read before its beforeAll ran");
    return md;
  };
}

/**
 * A `::: details` block holding a table of this head and these rows between the
 * `<!-- marker:start -->` and `<!-- marker:end -->` comments a spec index marks it with.
 */
export const markedTable = (marker: string, head: readonly string[], rows: readonly string[]) =>
  [
    "::: details",
    `<!-- ${marker}:start -->`,
    ...head,
    ...rows,
    `<!-- ${marker}:end -->`,
    ":::",
  ].join("\n");

/** A spec index of these blocks, under its title. */
export const specIndex = (...blocks: string[]) => ["# Overview", ...blocks, ""].join("\n\n");
