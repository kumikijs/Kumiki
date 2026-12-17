import type { MarkdownRenderer } from "vitepress";

type Token = ReturnType<MarkdownRenderer["parse"]>[number];

const LINED = ["softbreak", "hardbreak", "code_inline"];

/**
 * The line each line break and code span of an inline run is on, counted from the run's first.
 * Counting the breaks before a child is not enough: a code span, an image's alt text, a link's
 * title and raw HTML can each take in a newline and leave no break for it. So the run's source is
 * tokenized again, recording where each of these tokens starts; they come out in the order of the
 * run's own children, which the steps after tokenizing do not reorder.
 */
export function inlineLines(
  md: MarkdownRenderer,
  inline: Token,
  env: object,
): (child: Token) => number {
  const source = inline.content;
  const starts = new Map<string, number[]>(LINED.map((type) => [type, []]));
  class Recording extends md.inline.State {
    override push(type: string, tag: string, nesting: Token["nesting"]): Token {
      const token = super.push(type, tag, nesting);
      starts.get(type)?.push(this.pos);
      return token;
    }
  }
  md.inline.tokenize(new Recording(source, md, env, []));
  const lines = new Map<Token, number>();
  for (const child of inline.children ?? []) {
    const start = starts.get(child.type)?.shift();
    if (start !== undefined) lines.set(child, source.slice(0, start).split("\n").length - 1);
  }
  return (child) => {
    const line = lines.get(child);
    if (line === undefined) throw new Error(`no line recorded for a ${child.type} token`);
    return line;
  };
}
