import type { MarkdownRenderer } from "vitepress";
import { inlineStarts, lineAt } from "./inline-lines";

type Token = ReturnType<MarkdownRenderer["parse"]>[number];

/** A code span of an inline run, with where its delimiters start and end in the run's source. */
type Span = { content: string; markup: string; start: number; end: number };

/** Where a span opened at `start` ends: past the next run of exactly as many backticks. */
function spanEnd(source: string, start: number, markup: string): number {
  let from = start + markup.length;
  for (;;) {
    const run = source.indexOf("`", from);
    if (run === -1) throw new Error(`no closing ${markup} for the code span at ${start}`);
    let end = run;
    while (source[end] === "`") end++;
    if (end - run === markup.length) return end;
    from = end;
  }
}

function isEscaped(source: string, at: number): boolean {
  let backslashes = 0;
  while (source[at - 1 - backslashes] === "\\") backslashes++;
  return backslashes % 2 === 1;
}

/**
 * Whether the line after `from` holds a backtick that is not written as \` and that is either
 * left as text or opens a span closing on a later line. A span that closes on the line is passed
 * over whole.
 */
function strayBacktickOnLine(source: string, from: number, spans: readonly Span[]): boolean {
  const newline = source.indexOf("\n", from);
  const lineEnd = newline === -1 ? source.length : newline;
  for (let at = from; at < lineEnd; at++) {
    if (source[at] !== "`" || isEscaped(source, at)) continue;
    const span = spans.find((s) => s.start === at);
    if (span === undefined || span.end > lineEnd) return true;
    at = span.end - 1;
  }
  return false;
}

/**
 * The problems of one inline run's code spans, each with its line counted from the run's first. A
 * backslash escapes nothing inside a code span, so a backtick written there as \` either closes
 * the span or, in a span delimited by more backticks, shows with its backslash. A span is taken to
 * close early when its content ends in a backslash and the rest of its line holds the backtick its
 * writer meant to close it with: one left as text, or one that opens a span closing on a later
 * line.
 */
function spanProblems(
  md: MarkdownRenderer,
  inline: Token,
  env: object,
): { offset: number; problem: string }[] {
  const source = inline.content;
  const startOf = inlineStarts(md, inline, env);
  const spans = (inline.children ?? [])
    .filter((child) => child.type === "code_inline")
    .map((child): Span => {
      const start = startOf(child);
      const { content, markup } = child;
      return { content, markup, start, end: spanEnd(source, start, markup) };
    });
  return spans.flatMap((span) => {
    const offset = lineAt(source, span.start);
    if (span.content.includes("\\`")) {
      return [
        {
          offset,
          problem: `a code span keeps the backslash before a backtick in "${span.content}"`,
        },
      ];
    }
    const closedEarly =
      source[span.end - span.markup.length - 1] === "\\" &&
      strayBacktickOnLine(source, span.end, spans);
    return closedEarly
      ? [{ offset, problem: `a code span closes at the backtick after "${span.content}"` }]
      : [];
  });
}

/**
 * Where each page writes a backtick inside a code span as `` \` ``: such a span closes at that
 * backtick and the rest of it renders as text, or, delimited by more backticks, shows the
 * backslash. A span shows a backtick when a longer run of backticks than any inside it delimits
 * it. `read` answers a page's source by its path under the site.
 */
export function escapedBacktickProblems(
  md: MarkdownRenderer,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  return pages.flatMap((page) => {
    const env = {};
    // A table cell's inline run has no line of its own; it is on the line of its row.
    let line = 0;
    return md.parse(read(page), env).flatMap((token) => {
      line = token.map?.[0] ?? line;
      if (token.type !== "inline") return [];
      return spanProblems(md, token, env).map(
        ({ offset, problem }) => `${page}:${line + offset + 1}: ${problem}`,
      );
    });
  });
}
