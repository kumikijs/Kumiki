import type { MarkdownRenderer } from "vitepress";

type Token = ReturnType<MarkdownRenderer["parse"]>[number];

const PLACED = ["softbreak", "hardbreak", "code_inline"];

/**
 * Where each line break and code span of an inline run starts in the run's source. Tokens carry no
 * position, so the source is tokenized again, recording where each of these tokens is pushed; they
 * come out in the order of the run's own children, which the steps after tokenizing do not reorder.
 */
export function inlineStarts(
  md: MarkdownRenderer,
  inline: Token,
  env: object,
): (child: Token) => number {
  const pushed = new Map<string, number[]>(PLACED.map((type) => [type, []]));
  class Recording extends md.inline.State {
    override push(type: string, tag: string, nesting: Token["nesting"]): Token {
      const token = super.push(type, tag, nesting);
      pushed.get(type)?.push(this.pos);
      return token;
    }
  }
  md.inline.tokenize(new Recording(inline.content, md, env, []));
  const starts = new Map<Token, number>();
  for (const child of inline.children ?? []) {
    const start = pushed.get(child.type)?.shift();
    if (start !== undefined) starts.set(child, start);
  }
  return (child) => {
    const start = starts.get(child);
    if (start === undefined) throw new Error(`no start recorded for a ${child.type} token`);
    return start;
  };
}

/** The line of `source` that `at` is on, counted from its first. */
export function lineAt(source: string, at: number): number {
  return source.slice(0, at).split("\n").length - 1;
}

/**
 * The line each line break and code span of an inline run is on, counted from the run's first.
 * Counting the breaks before a child is not enough: a code span, an image's alt text, a link's
 * title and raw HTML can each take in a newline and leave no break for it.
 */
export function inlineLines(
  md: MarkdownRenderer,
  inline: Token,
  env: object,
): (child: Token) => number {
  const startOf = inlineStarts(md, inline, env);
  return (child) => lineAt(inline.content, startOf(child));
}
