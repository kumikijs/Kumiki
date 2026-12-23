import type { MarkdownRenderer } from "vitepress";

export type Token = ReturnType<MarkdownRenderer["parse"]>[number];

/** A table row's cells, each its inline token: a row has one at least. */
export type Row = [Token, ...Token[]];

/** The text of an inline token's code spans, in order. */
export const codeSpans = (inline: Token | undefined) =>
  inline?.children?.flatMap((c) => (c.type === "code_inline" ? [c.content] : [])) ?? [];

/**
 * The cells of each body row of the table between two marker comments, each cell its inline
 * token, or undefined without both markers in that order.
 */
export function markedTableRows(tokens: Token[], start: string, end: string): Row[] | undefined {
  const isMarker = (token: Token, marker: string) =>
    token.type === "html_block" && token.content.includes(marker);
  const from = tokens.findIndex((t) => isMarker(t, start));
  const to = tokens.findIndex((t, i) => i > from && isMarker(t, end));
  if (from < 0 || to < 0) return undefined;
  const table = tokens.slice(from, to);
  const rows: Row[] = [];
  for (const [i, t] of table.entries()) {
    const cell = table[i + 1];
    if (t.type !== "td_open" || !cell) continue;
    if (table[i - 1]?.type === "tr_open") rows.push([cell]);
    else rows.at(-1)?.push(cell);
  }
  return rows;
}

/**
 * The directory each locale keeps its spec in: the root locale's at `spec/`, any other's under
 * its key. `locales` is the site's locale config; a site that configures none serves the root
 * locale alone.
 */
export function specDirs(locales: Readonly<Record<string, unknown>>): string[] {
  const keys = Object.keys(locales);
  return (keys.length > 0 ? keys : ["root"]).map((locale) =>
    locale === "root" ? "spec" : `${locale}/spec`,
  );
}
