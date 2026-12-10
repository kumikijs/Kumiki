import type { MarkdownRenderer } from "vitepress";

type Token = ReturnType<MarkdownRenderer["parse"]>[number];

const endsElement = (token: Token | undefined): boolean =>
  token !== undefined &&
  (token.type === "code_inline" || token.type === "image" || token.nesting === -1);

const startsElement = (token: Token | undefined): boolean =>
  token !== undefined &&
  (token.type === "code_inline" || token.type === "image" || token.nesting === 1);

/**
 * The lines of one inline run, counted from the run's first, that end in an inline element (a code
 * span, an image, the close of emphasis or a link) where the next line of the run starts with one.
 * The line break between them renders as a bare newline, which Vue drops between two elements when
 * VitePress compiles the page, so the two show with nothing between them.
 */
function runTogetherLines(inline: Token): number[] {
  // Emphasis can leave an empty text token behind its close, which renders nothing.
  const children = (inline.children ?? []).filter((t) => t.type !== "text" || t.content !== "");
  let offset = 0;
  return children.flatMap((child, i) => {
    if (child.type !== "softbreak" && child.type !== "hardbreak") return [];
    offset++;
    const runsTogether =
      child.type === "softbreak" && endsElement(children[i - 1]) && startsElement(children[i + 1]);
    return runsTogether ? [offset - 1] : [];
  });
}

/**
 * Where each page writes two inline elements on consecutive lines of a paragraph, such as error
 * messages quoted one per line: they render run together. A blank line (`>` in a quote) makes each
 * its own paragraph. `read` answers a page's source by its path under the site.
 */
export function runTogetherProblems(
  md: MarkdownRenderer,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  return pages.flatMap((page) => {
    let line = 0;
    return md.parse(read(page), {}).flatMap((token) => {
      line = token.map?.[0] ?? line;
      if (token.type !== "inline") return [];
      return runTogetherLines(token).map(
        (offset) =>
          `${page}:${line + offset + 1}: this line ends in an inline element and the next starts with one, so nothing renders between them`,
      );
    });
  });
}
