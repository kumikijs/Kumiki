import type { MarkdownRenderer } from "vitepress";
import { inlineLines } from "./inline-lines";

type Token = ReturnType<MarkdownRenderer["parse"]>[number];

// Raw HTML is an element where it writes a tag: an opening tag starts one, and a closing tag, a
// self-closing one or a void element's ends one. A comment or a declaration is neither.
const opensTag = (token: Token): boolean =>
  token.type === "html_inline" && /^<[A-Za-z]/.test(token.content);

const closesTag = (token: Token): boolean =>
  token.type === "html_inline" &&
  (/^<\//.test(token.content) ||
    /\/>$/.test(token.content) ||
    /^<(?:area|br|col|embed|hr|img|input|wbr)\b/i.test(token.content));

const endsElement = (token: Token | undefined): boolean =>
  token !== undefined &&
  (token.type === "code_inline" ||
    token.type === "image" ||
    token.nesting === -1 ||
    closesTag(token));

const startsElement = (token: Token | undefined): boolean =>
  token !== undefined &&
  (token.type === "code_inline" ||
    token.type === "image" ||
    token.nesting === 1 ||
    opensTag(token));

/**
 * The lines of one inline run, counted from the run's first, that end in an inline element where
 * the next line of the run starts with one. An element is an image, a code span, a tag's open or
 * close (emphasis, strikethrough, a link) or a tag written as raw HTML. The soft line break between
 * them renders as a bare newline, which Vue drops between two elements when VitePress compiles the
 * page, so the two show with nothing between them.
 */
function runTogetherLines(md: MarkdownRenderer, inline: Token, env: object): number[] {
  const lineOf = inlineLines(md, inline, env);
  // Emphasis leaves empty text tokens around its open and close, which render nothing.
  const children = (inline.children ?? []).filter((t) => t.type !== "text" || t.content !== "");
  return children.flatMap((child, i) =>
    child.type === "softbreak" && endsElement(children[i - 1]) && startsElement(children[i + 1])
      ? [lineOf(child)]
      : [],
  );
}

/**
 * Where each page writes two inline elements on consecutive lines of one paragraph, such as error
 * messages quoted one per line: they render run together. `read` answers a page's source by its
 * path under the site.
 */
export function runTogetherProblems(
  md: MarkdownRenderer,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  return pages.flatMap((page) => {
    const env = {};
    let line = 0;
    return md.parse(read(page), env).flatMap((token) => {
      line = token.map?.[0] ?? line;
      if (token.type !== "inline") return [];
      return runTogetherLines(md, token, env).map(
        (offset) =>
          `${page}:${line + offset + 1}: this line ends in an inline element and the next starts with one, so nothing renders between them`,
      );
    });
  });
}
