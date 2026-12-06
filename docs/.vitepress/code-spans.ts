import type { MarkdownRenderer } from "vitepress";

type Token = ReturnType<MarkdownRenderer["parse"]>[number];

/**
 * The code spans of one inline run that close at a backtick their writer escaped, each with its
 * line counted from the run's first. A backslash escapes nothing inside a code span, so the span
 * ends in that backslash, and the backticks escaped after it are left as text.
 */
function escapedClosings(inline: Token): { content: string; offset: number }[] {
  const children = inline.children ?? [];
  let offset = 0;
  return children.flatMap((child, i) => {
    if (child.type === "softbreak" || child.type === "hardbreak") offset++;
    const closedEarly =
      child.type === "code_inline" &&
      child.content.endsWith("\\") &&
      children.slice(i + 1).some((t) => t.type === "text" && t.content.includes("`"));
    return closedEarly ? [{ content: child.content, offset }] : [];
  });
}

/**
 * Where each page writes a backtick inside a code span as `` \` ``: such a span closes at that
 * backtick and the rest of it renders as text. A span shows a backtick when a longer run of
 * backticks delimits it. `read` answers a page's source by its path under the site.
 */
export function escapedBacktickProblems(
  md: MarkdownRenderer,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  return pages.flatMap((page) => {
    // A table cell's inline run has no line of its own; it is on the line of its row.
    let line = 0;
    return md.parse(read(page), {}).flatMap((token) => {
      line = token.map?.[0] ?? line;
      if (token.type !== "inline") return [];
      return escapedClosings(token).map(
        ({ content, offset }) =>
          `${page}:${line + offset + 1}: a code span closes at the backtick after "${content}"`,
      );
    });
  });
}
