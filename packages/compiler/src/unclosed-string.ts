import type { Pos, Token } from "./ast.ts";
import { isDigit, isIdentStart, opensComment } from "./characters.ts";
import { FILE_MARK, placeOf } from "./program-files.ts";

type StrToken = Token & { kind: "str" };

/** Where a string starts: its line and column, from 1. */
type Start = { line: number; col: number };

/** A string that goes on past the line it starts on, and what it costs to read it as meant. */
type Spanning = Start & { cost: number };

/** What is read from the start of a line, outside any string, to the next such line. */
type Stretch = { spanning: Spanning[]; next: number };

/** The cheapest reading of a file from some line on, and the strings it closes on their line. */
type Reading = { cost: number; closed?: { at: Start; then: Reading } };

// A reading that closes two strings on purpose costs more than one string meant to span lines,
// whatever is in it, so a text written over several lines is not blamed for an error elsewhere.
const SPANS = 1;
const HIDES_DEFINITION = 2;
const MOST_HIDDEN = 2;
const CLOSES = 3;
const MEETS_TEXT = 4;
const NEVER_ENDS = 1000;

const DEFINITION =
  /^[ \t]*(?:(?:type|slot|effect|reducer|tile|fn|theme|motion|test)[ \t]+[A-Za-z_][\w-]*[ \t]*(?:[:=(]|[a-z-]+[ \t]*=|\r?$)|app[ \t]+[A-Za-z_][\w-]*[ \t]*(?:[a-z]+[ \t]*=|\r?$))/;

/**
 * Marks each string of `tokens`, read from `source`, that lacks its closing quote. Where the lexer
 * did not stop, only a file with a line break in a string can have one.
 */
export function noteUnclosedStrings(
  source: string,
  tokens: readonly Token[],
  stopped: boolean,
): void {
  const byFile = new Map<string | undefined, StrToken[]>();
  for (const t of tokens) {
    if (t.kind !== "str") continue;
    const strings = byFile.get(t.pos.file?.path);
    if (strings) strings.push(t);
    else byFile.set(t.pos.file?.path, [t]);
  }
  let lines: string[] | undefined;
  for (const strings of byFile.values()) {
    if (!stopped && !strings.some((t) => t.value.includes("\n"))) continue;
    lines ??= source.split("\n");
    const { line, file } = strings[0]!.pos;
    const first = file === undefined ? 0 : line - file.line;
    const end = lines.findIndex((text, n) => n >= first && text.startsWith(FILE_MARK));
    const unclosed = unclosedStrings(lines.slice(first, end === -1 ? undefined : end));
    for (const at of unclosed) {
      const t = strings.find(({ pos }) => pos.line === first + at.line && pos.col === at.col);
      if (t) t.unclosed = true;
    }
  }
}

/** Where each string that lacks its closing quote starts in `source`, as far as its text tells. */
export function unclosedIn(source: string): Start[] {
  const lines = source.split("\n");
  const marks = lines.flatMap((text, n) => (text.startsWith(FILE_MARK) ? [n] : []));
  const files = source.startsWith(FILE_MARK) ? marks : [-1];
  return files.flatMap((mark, k) =>
    unclosedStrings(lines.slice(mark + 1, files[k + 1])).map(({ line, col }) => ({
      line: mark + 1 + line,
      col,
    })),
  );
}

/** What a message about an error at `pos` adds when a string before it lacks its closing quote. */
export function unclosedStringHint(tokens: readonly Token[], pos: Pos): string {
  const open = tokens.find(
    (t) => t.kind === "str" && t.unclosed === true && t.pos.file?.path === pos.file?.path,
  );
  if (open === undefined || open.pos.line > pos.line) return "";
  return ` — does the string that starts at ${placeOf(open.pos)} lack its closing quote?`;
}

/**
 * The strings of a file that lack their closing quote, as far as its text tells: read so that each
 * ends on its own line, the rest of the file has the fewest strings that run on over several
 * lines and the fewest definitions inside a string. One missing quote turns every string after it
 * inside out, so that the lexer stops far from it.
 */
export function unclosedStrings(lines: readonly string[]): Start[] {
  const from: Reading[] = [];
  from[lines.length] = { cost: 0 };
  for (let n = lines.length - 1; n >= 0; n--) {
    const { spanning, next } = stretchFrom(lines, n);
    let best: Reading = from[next]!;
    let before = spanning.reduce((sum, s) => sum + s.cost, 0);
    best = { ...best, cost: best.cost + before };
    for (const s of [...spanning].reverse()) {
      before -= s.cost;
      // `s.line` counts from 1, so it is the index of the line after the string's own.
      const then = from[s.line]!;
      const cost = before + CLOSES + then.cost;
      if (cost < best.cost) best = { cost, closed: { at: { line: s.line, col: s.col }, then } };
    }
    from[n] = best;
  }
  const closed: Start[] = [];
  for (let at = from[0]?.closed; at !== undefined; at = at.then.closed) closed.push(at.at);
  return closed;
}

function stretchFrom(lines: readonly string[], from: number): Stretch {
  const spanning: Spanning[] = [];
  // The first string of the line that ends at what is likely the next one's first quote.
  let suspect: Start | undefined;
  let n = from;
  let col = 0;
  while (true) {
    const text = lines[n]!;
    while (col < text.length && text[col] !== '"') {
      if (text[col] === "#" && opensComment(text, col)) return { spanning, next: n + 1 };
      col += 1;
    }
    if (col >= text.length) return { spanning, next: n + 1 };
    const start = { line: n + 1, col: col + 1 };
    const end = endOfString(lines, n, col + 1);
    if (end === undefined) {
      const cost = NEVER_ENDS + costOf(lines.slice(n + 1));
      spanning.push({ ...(suspect ?? start), cost });
      return { spanning, next: lines.length };
    }
    const meets = meetsText(lines[end.line]![end.col + 1]);
    if (end.line > n) {
      const cost = costOf(lines.slice(n + 1, end.line + 1)) + (meets ? MEETS_TEXT : 0);
      spanning.push({ ...(suspect ?? start), cost });
      suspect = undefined;
    } else if (meets) {
      suspect ??= start;
    }
    n = end.line;
    col = end.col + 1;
  }
}

/**
 * Whether `next`, right after the quote that ends a string, is text: no name, number or path
 * starts there, so that quote is the next string's first.
 */
function meetsText(next: string | undefined): boolean {
  return next !== undefined && (isIdentStart(next) || isDigit(next) || "$/\\".includes(next));
}

function endOfString(
  lines: readonly string[],
  line: number,
  col: number,
): { line: number; col: number } | undefined {
  for (let n = line, at = col; n < lines.length; n++, at = 0) {
    const text = lines[n]!;
    for (; at < text.length; at++) {
      if (text[at] === '"') return { line: n, col: at };
      if (text[at] === "\\") at += 1;
    }
  }
  return undefined;
}

function costOf(goesOnOver: readonly string[]): number {
  const hidden = goesOnOver.filter((line) => DEFINITION.test(line)).length;
  return SPANS + HIDES_DEFINITION * Math.min(hidden, MOST_HIDDEN);
}
