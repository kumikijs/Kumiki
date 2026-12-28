/** What a Markdown text is drawn as: a text, a link, or an element of `tag` around its children. */
export type MarkdownNode = string | MarkdownElement;

export type MarkdownElement = {
  tag: MarkdownTag;
  attrs?: Readonly<Record<string, string>>;
  /** Where an `a` leads, as the text wrote it. */
  to?: string;
  children: MarkdownNode[];
};

type MarkdownTag =
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "p"
  | "blockquote"
  | "ul"
  | "ol"
  | "li"
  | "pre"
  | "code"
  | "hr"
  | "br"
  | "em"
  | "strong"
  | "a";

/** How deep blocks, and emphasis in a line, nest. What a text nests deeper stays as written, so no text overflows the stack. */
const MAX_NESTING = 100;

/** The elements `source`, a Markdown text, is drawn as. */
export function parseMarkdown(source: string): MarkdownNode[] {
  return parseBlocks(source.split(/\r\n|\r|\n/), 0).blocks;
}

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const FENCE = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})(.*)$/;
const QUOTE = /^ {0,3}>/;
const ITEM = /^ {0,3}(?:([-+*])|(\d{1,9})([.)]))(?=[ \t]|$)/;

const isBlank = (line: string): boolean => line.trim() === "";
const indentOf = (line: string): number => line.length - line.trimStart().length;

/** The tabs that indent `line`, which begins at `column`, as the spaces up to the next multiple of four. */
function spaced(line: string, column = 0): string {
  const indent = /^[ \t]*/.exec(line)?.[0] ?? "";
  if (!indent.includes("\t")) return line;
  let spaces = "";
  for (const c of indent) {
    spaces += c === "\t" ? " ".repeat(4 - ((column + spaces.length) % 4)) : " ";
  }
  return spaces + line.slice(indent.length);
}

const isRule = (line: string): boolean => /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);

/** Whether `line`, read where a paragraph is open, ends it. Of the numbered items only a first one does, since a number may wrap to the start of a line. */
function endsParagraph(line: string, nested: boolean): boolean {
  if (isBlank(line) || HEADING.test(line) || FENCE.test(line) || isRule(line)) return true;
  if (!nested) return false;
  if (QUOTE.test(line)) return true;
  const item = ITEM.exec(line);
  if (!item || isBlank(line.slice(item[0].length))) return false;
  return item[2] === undefined || Number(item[2]) === 1;
}

/** Says of each line a quote or a list item takes whether a paragraph is open after it, which the next line may go on with though it has no marker. */
function paragraphTracker(): (line: string) => boolean {
  let fence: string | undefined;
  let open = false;
  return (line) => {
    let inner = line;
    let marker = QUOTE.exec(inner) ?? ITEM.exec(inner);
    for (let n = 0; marker && n < MAX_NESTING && !isRule(inner); n++) {
      inner = inner.slice(marker[0].length);
      marker = QUOTE.exec(inner) ?? ITEM.exec(inner);
    }
    const mark = FENCE.exec(inner)?.[2];
    if (fence !== undefined) {
      if (mark?.startsWith(fence)) fence = undefined;
      return false;
    }
    fence = mark;
    const text = open || indentOf(inner) <= 3;
    open = text && !mark && !isBlank(inner) && !HEADING.test(inner) && !isRule(inner);
    return open;
  };
}

/** `line` as one that goes on with a paragraph, indented so that it is read as no other block. */
const continued = (line: string): string => `    ${line.trimStart()}`;

/** The blocks of `lines`, and whether a blank line sets two of them apart. */
function parseBlocks(
  lines: readonly string[],
  depth: number,
): { blocks: MarkdownElement[]; apart: boolean } {
  const blocks: MarkdownElement[] = [];
  const nested = depth < MAX_NESTING;
  let apart = false;
  let blank = false;
  let i = 0;
  const at = (n: number): string => spaced(lines[n] ?? "");

  while (i < lines.length) {
    const line = at(i);
    if (isBlank(line)) {
      blank = true;
      i++;
      continue;
    }
    if (blank && blocks.length > 0) apart = true;
    blank = false;

    if (indentOf(line) > 3) {
      const code: string[] = [];
      let end = i;
      for (; i < lines.length && (isBlank(at(i)) || indentOf(at(i)) > 3); i++) {
        code.push(at(i).slice(4));
        if (!isBlank(at(i))) end = i + 1;
      }
      code.length -= i - end;
      i = end;
      blocks.push(codeBlock(code));
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const [, indent = "", mark = "", info = ""] = fence;
      const closing = new RegExp(`^ {0,3}${mark[0]}{${mark.length},}[ \\t]*$`);
      const code: string[] = [];
      for (i++; i < lines.length && !closing.test(at(i)); i++) {
        const text = lines[i] ?? "";
        code.push(text.slice(Math.min(indent.length, indentOf(text))));
      }
      i++;
      blocks.push(codeBlock(code, unescaped(info.trim().split(/\s/)[0] ?? "")));
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const text = (heading[2] ?? "").trim().replace(/(^|[ \t])#+$/, "");
      blocks.push(headed((heading[1] ?? "").length, text.trimEnd()));
      i++;
      continue;
    }

    if (isRule(line)) {
      blocks.push({ tag: "hr", children: [] });
      i++;
      continue;
    }

    if (nested && QUOTE.test(line)) {
      const quoted: string[] = [];
      const open = paragraphTracker();
      let goesOn = false;
      for (; i < lines.length; i++) {
        const next = at(i);
        const mark = QUOTE.exec(next);
        if (mark) {
          const inner = spaced(next.slice(mark[0].length), mark[0].length).replace(/^ /, "");
          quoted.push(inner);
          goesOn = open(inner);
        } else if (goesOn && !ITEM.test(next) && !endsParagraph(next, true)) {
          quoted.push(continued(next));
        } else break;
      }
      blocks.push({ tag: "blockquote", children: parseBlocks(quoted, depth + 1).blocks });
      continue;
    }

    if (nested && ITEM.test(line)) {
      const list = parseList(at, i, lines.length, depth);
      blocks.push(list.block);
      i = list.end;
      continue;
    }

    const text = [line.trimStart()];
    let level = 0;
    for (i++; i < lines.length; i++) {
      const next = at(i);
      const underline = UNDERLINE.exec(next)?.[1];
      if (underline !== undefined) {
        level = underline.startsWith("=") ? 1 : 2;
        i++;
        break;
      }
      if (endsParagraph(next, nested)) break;
      text.push(next.trimStart());
    }
    const joined = text.join("\n").trimEnd();
    blocks.push(level > 0 ? headed(level, joined) : { tag: "p", children: parseInline(joined) });
  }
  return { blocks, apart };
}

function headed(level: number, text: string): MarkdownElement {
  return { tag: `h${level}` as MarkdownTag, children: parseInline(text) };
}

function codeBlock(lines: string[], lang = ""): MarkdownElement {
  const code: MarkdownElement = {
    tag: "code",
    children: lines.length > 0 ? [lines.join("\n")] : [],
  };
  if (lang !== "") code.attrs = { "data-lang": lang };
  return { tag: "pre", children: [code] };
}

/** The list that begins at line `start`, and the line after it. */
function parseList(
  at: (n: number) => string,
  start: number,
  length: number,
  depth: number,
): { block: MarkdownElement; end: number } {
  const first = ITEM.exec(at(start));
  /** What tells one list from the one after it: the bullet, or what follows the number. */
  const kind = first?.[1] ?? first?.[3];
  const items: { blocks: MarkdownElement[] }[] = [];
  let loose = false;
  let i = start;
  let end = start;
  for (;;) {
    const line = i < length ? at(i) : "";
    const marker = ITEM.exec(line);
    if (!marker || (marker[1] ?? marker[3]) !== kind || isRule(line)) break;
    if (i > end) loose = true;

    const rest = spaced(line.slice(marker[0].length), marker[0].length);
    const pad = isBlank(rest) || indentOf(rest) > 4 ? 1 : indentOf(rest);
    const offset = marker[0].length + pad;
    const content = [rest.slice(pad)];
    const open = paragraphTracker();
    let goesOn = open(content[0] ?? "");
    end = ++i;
    for (; i < length; i++) {
      const next = at(i);
      if (isBlank(next)) {
        // An item that begins with a blank line ends at the second one.
        if (content.every(isBlank)) break;
        content.push("");
        goesOn = false;
        continue;
      }
      if (indentOf(next) >= offset) {
        content.push(next.slice(offset));
        goesOn = open(content.at(-1) ?? "");
      } else if (goesOn && !ITEM.test(next) && !endsParagraph(next, true)) {
        content.push(continued(next));
      } else break;
      end = i + 1;
    }
    content.length -= Math.min(i - end, content.length);
    const { blocks, apart } = parseBlocks(content, depth + 1);
    items.push({ blocks });
    if (apart) loose = true;
    while (i < length && isBlank(at(i))) i++;
  }
  const children = items.map(
    ({ blocks }): MarkdownElement => ({
      tag: "li",
      children: loose ? blocks : blocks.flatMap((b) => (b.tag === "p" ? b.children : [b])),
    }),
  );
  if (first?.[2] === undefined) return { block: { tag: "ul", children }, end };
  const from = Number(first[2]);
  return {
    block: { tag: "ol", ...(from !== 1 && { attrs: { start: String(from) } }), children },
    end,
  };
}

/** A run of `*` or `_`, which emphasises what it and another one enclose. */
type Run = { mark: string; count: number; length: number; opens: boolean; closes: boolean };

/** A node with how deep it nests, counting an image within a link as the link it would be. */
type Drawn = { node: MarkdownNode; depth: number };

type Piece = Drawn | Run;

type Bracket = { at: number; image: boolean };

const SPECIAL = /[\\`<![\]*_\n]/g;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const URL_IN_ANGLES = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/y;
const MAIL_IN_ANGLES = /<([^\s<>@\\]+@[^\s<>@\\]+)>/y;

const plain = (text: string): Drawn => ({ node: text, depth: 0 });

function unescaped(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

/** The nodes one paragraph or heading is drawn as. */
function parseInline(text: string): MarkdownNode[] {
  const pieces: Piece[] = [];
  const brackets: Bracket[] = [];
  /** How many of `brackets` are around a link, which takes no other link. */
  let aroundLink = 0;
  /** The lengths of backtick run known to have no other in the rest of the text. */
  const unclosed = new Set<number>();
  let i = 0;

  const close = (): void => {
    const opener = brackets.pop();
    if (!opener) {
      pieces.push(plain("]"));
      return;
    }
    const active = opener.image || brackets.length >= aroundLink;
    aroundLink = Math.min(aroundLink, brackets.length);
    const link = active ? linkAfter(text, i) : undefined;
    const label = link && emphasised(pieces.slice(opener.at + 1));
    if (!link || !label || label.depth >= MAX_NESTING) {
      // What is too deep for this link is too deep for each one around it.
      if (label) aroundLink = brackets.length = 0;
      pieces.push(plain("]"));
      return;
    }
    pieces.length = opener.at;
    const children = withoutLinks(label.nodes);
    // An image is a link to it, so that a text of someone else's makes the page load nothing.
    if (opener.image && children.length === 0) children.push(link.to);
    const node: MarkdownElement = { tag: "a", to: link.to, children };
    if (link.title !== undefined) node.attrs = { title: link.title };
    pieces.push({ node, depth: label.depth + 1 });
    if (!opener.image) aroundLink = brackets.length;
    i = link.end;
  };

  while (i < text.length) {
    SPECIAL.lastIndex = i;
    const found = SPECIAL.exec(text);
    const next = found ? found.index : text.length;
    const c = found?.[0];
    const before = text.slice(i, next);
    if (next > i) pieces.push(plain(c === "\n" ? before.trimEnd() : before));
    if (c === undefined) break;
    i = next + 1;
    if (c === "\n") {
      pieces.push({ node: { tag: "br", children: [] }, depth: 0 }, plain("\n"));
    } else if (c === "\\") {
      const escaped = text[i] ?? "";
      if (ESCAPABLE.test(escaped)) {
        pieces.push(plain(escaped));
        i++;
      } else if (escaped !== "\n") pieces.push(plain(c));
    } else if (c === "`") {
      const ticks = runLength(text, next);
      i = next + ticks;
      const end = unclosed.has(ticks) ? -1 : closingTicks(text, i, ticks);
      if (end === -1) {
        unclosed.add(ticks);
        pieces.push(plain("`".repeat(ticks)));
      } else {
        const code = text.slice(i, end).replaceAll("\n", " ");
        const padded = /^ .* $/.test(code) && !isBlank(code);
        const children = [padded ? code.slice(1, -1) : code];
        pieces.push({ node: { tag: "code", children }, depth: 0 });
        i = end + ticks;
      }
    } else if (c === "<") {
      const url = matchAt(URL_IN_ANGLES, text, next);
      const mail = url ?? matchAt(MAIL_IN_ANGLES, text, next);
      if (mail === undefined) pieces.push(plain(c));
      else {
        const to = url ?? `mailto:${mail}`;
        pieces.push({ node: { tag: "a", to, children: [mail] }, depth: 1 });
        i = next + mail.length + 2;
        aroundLink = brackets.length;
      }
    } else if (c === "[") {
      brackets.push({ at: pieces.length, image: false });
      pieces.push(plain(c));
    } else if (c === "!" && text[i] === "[") {
      brackets.push({ at: pieces.length, image: true });
      pieces.push(plain("!["));
      i++;
    } else if (c === "]") {
      close();
    } else if (c === "*" || c === "_") {
      const length = runLength(text, next);
      i = next + length;
      pieces.push(runAt(text, next, c, length));
    } else pieces.push(plain(c));
  }
  return emphasised(pieces).nodes;
}

function matchAt(sticky: RegExp, text: string, at: number): string | undefined {
  sticky.lastIndex = at;
  return sticky.exec(text)?.[1];
}

function runLength(text: string, at: number): number {
  let end = at + 1;
  while (text[end] === text[at]) end++;
  return end - at;
}

/** Where the backtick run of exactly `ticks` that closes the one before `from` begins, or -1. */
function closingTicks(text: string, from: number, ticks: number): number {
  for (let at = text.indexOf("`", from); at !== -1; at = text.indexOf("`", at)) {
    const length = runLength(text, at);
    if (length === ticks) return at;
    at += length;
  }
  return -1;
}

const PUNCTUATION = /[\p{P}\p{S}]/u;
const EAST_ASIAN = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Bopo}\uff00-\uffef]/u;

/**
 * Whether the run opens emphasis or closes it, by what is on either side of it. Text in Chinese,
 * Japanese and Korean has no spaces around it, so one of its characters outside the run counts as
 * one, and its punctuation inside the run as a letter.
 */
function runAt(text: string, at: number, mark: string, length: number): Run {
  const before = [...text.slice(Math.max(0, at - 2), at)].at(-1) ?? " ";
  const after = [...text.slice(at + length, at + length + 2)][0] ?? " ";
  const punctuation = (c: string): boolean => PUNCTUATION.test(c) && !EAST_ASIAN.test(c);
  const leads = (inside: string, outside: string): boolean =>
    /\S/.test(inside) &&
    (!punctuation(inside) ||
      /\s/.test(outside) ||
      PUNCTUATION.test(outside) ||
      EAST_ASIAN.test(outside));
  const left = leads(after, before);
  const right = leads(before, after);
  const within = left && right && mark === "_";
  return {
    mark,
    count: length,
    length,
    opens: left && (!within || PUNCTUATION.test(before)),
    closes: right && (!within || PUNCTUATION.test(after)),
  };
}

/** Whether `closer` closes what `opener` opens. Where one of the two could do either, lengths that add up to a multiple of three do not pair, so `*a**b*` is one emphasis. */
function pairs(opener: Run, closer: Run): boolean {
  if (opener.mark !== closer.mark) return false;
  if (!opener.closes && !closer.opens) return true;
  if ((opener.length + closer.length) % 3 !== 0) return true;
  return opener.length % 3 === 0 && closer.length % 3 === 0;
}

/** The nodes of `pieces`, with what its runs enclose emphasised and the runs left over as text. */
function emphasised(pieces: readonly Piece[]): { nodes: MarkdownNode[]; depth: number } {
  const out: Piece[] = [];
  /** Where in `out` the runs are that may open emphasis. */
  const openers: number[] = [];
  /** For each kind of closing run, how many of `openers` are known not to pair with it. */
  const passed = new Map<string, number>();

  const close = (closer: Run): boolean => {
    const kind = `${closer.mark}${closer.opens}${closer.length % 3}`;
    const stop = passed.get(kind) ?? 0;
    let k = openers.length - 1;
    while (k >= stop && !pairs(out[openers[k] ?? 0] as Run, closer)) k--;
    if (k < stop) {
      passed.set(kind, openers.length);
      return false;
    }
    const at = openers[k] ?? 0;
    const opener = out[at] as Run;
    const { nodes: children, depth } = textOf(out.slice(at + 1));
    if (depth >= MAX_NESTING) {
      openers.length = 0;
      return false;
    }
    out.length = at + 1;
    openers.length = k + 1;
    const size = opener.count > 1 && closer.count > 1 ? 2 : 1;
    opener.count -= size;
    closer.count -= size;
    if (opener.count === 0) {
      out.pop();
      openers.pop();
    }
    for (const [key, count] of passed) passed.set(key, Math.min(count, openers.length));
    out.push({ node: { tag: size === 2 ? "strong" : "em", children }, depth: depth + 1 });
    return true;
  };

  for (const piece of pieces) {
    if ("node" in piece) {
      out.push(piece);
      continue;
    }
    const run = { ...piece };
    while (run.closes && run.count > 0 && close(run)) {}
    if (run.count === 0) continue;
    if (run.opens) openers.push(out.length);
    out.push(run);
  }
  return textOf(out);
}

/** `pieces` as nodes, a run among them as the text it is, and how deep they nest. */
function textOf(pieces: readonly Piece[]): { nodes: MarkdownNode[]; depth: number } {
  const nodes: MarkdownNode[] = [];
  let depth = 0;
  for (const piece of pieces) {
    const node = "node" in piece ? piece.node : piece.mark.repeat(piece.count);
    if ("node" in piece) depth = Math.max(depth, piece.depth);
    const last = nodes.at(-1);
    if (typeof node === "string" && typeof last === "string") nodes[nodes.length - 1] = last + node;
    else nodes.push(node);
  }
  return { nodes, depth };
}

/** `nodes` with each link among them, which only an image is by now, as the text it is named by. */
function withoutLinks(nodes: readonly MarkdownNode[]): MarkdownNode[] {
  return nodes.flatMap((node): MarkdownNode[] => {
    if (typeof node === "string") return [node];
    const children = withoutLinks(node.children);
    return node.tag === "a" ? children : [{ ...node, children }];
  });
}

const SPACE = /[ \t\n]*/y;
const DESTINATION = /<((?:[^\\<>\n]|\\.)*)>/y;
const TITLE = /("(?:[^\\"]|\\.)*"|'(?:[^\\']|\\.)*'|\((?:[^\\()]|\\.)*\))/sy;

/** The target and the title written in the parentheses at `at`, and where they end. */
function linkAfter(
  text: string,
  at: number,
): { to: string; title: string | undefined; end: number } | undefined {
  if (text[at] !== "(") return undefined;
  const skipSpace = (from: number): number => {
    SPACE.lastIndex = from;
    SPACE.exec(text);
    return SPACE.lastIndex;
  };
  const start = skipSpace(at + 1);
  const angled = matchAt(DESTINATION, text, start);
  if (angled === undefined && text[start] === "<") return undefined;
  const written = angled ?? bareDestination(text, start);
  let end = start + written.length + (angled === undefined ? 0 : 2);
  const gap = skipSpace(end);
  const title = gap > end ? matchAt(TITLE, text, gap) : undefined;
  end = title === undefined ? gap : skipSpace(gap + title.length);
  if (text[end] !== ")") return undefined;
  return {
    to: unescaped(written),
    title: title === undefined ? undefined : unescaped(title.slice(1, -1)),
    end: end + 1,
  };
}

/** The target at `at` that is not in angle brackets: up to a space, or to a `)` it did not open. */
function bareDestination(text: string, at: number): string {
  let open = 0;
  let end = at;
  for (; end < text.length; end++) {
    const c = text[end] ?? "";
    if (c <= " " || (c === ")" && open === 0)) break;
    if (c === "(") open++;
    else if (c === ")") open--;
    else if (c === "\\" && ESCAPABLE.test(text[end + 1] ?? "")) end++;
  }
  return text.slice(at, end);
}
