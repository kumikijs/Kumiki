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

const SPACES = " \t";
const isSpace = (c: string | undefined): boolean => c !== undefined && SPACES.includes(c);

/** Without the spaces and tabs at its end. Others are text, such as the full-width space of a Japanese paragraph. */
function trimEnd(text: string): string {
  let end = text.length;
  while (isSpace(text[end - 1])) end--;
  return text.slice(0, end);
}

/**
 * A line read from the left. Its spaces and tabs are counted in columns, a tab reaching to the next
 * multiple of four, and a tab that is taken in part leaves the rest of it as spaces.
 */
class Line {
  private readonly line: string;
  private at = 0;
  private column = 0;
  private cut = false;
  /** Where the text after the spaces and tabs at `at` begins. */
  private textAt = 0;
  private textColumn = 0;
  private rule: { from: number; to: number } | undefined;

  constructor(line: string) {
    this.line = line;
    this.findText();
  }

  private findText(): void {
    this.textAt = this.at;
    this.textColumn = this.column;
    for (; isSpace(this.line[this.textAt]); this.textAt++) {
      this.textColumn += this.line[this.textAt] === "\t" ? 4 - (this.textColumn % 4) : 1;
    }
  }

  /** How many columns the text is indented by. */
  get indent(): number {
    return this.textColumn - this.column;
  }

  get blank(): boolean {
    return this.textAt === this.line.length;
  }

  /** What `form`, a sticky expression, reads at the text. */
  match(form: RegExp): RegExpExecArray | null {
    form.lastIndex = this.textAt;
    return form.exec(this.line);
  }

  /** Whether the text is three or more of one mark and nothing else. */
  get isRule(): boolean {
    this.rule ??= ruleIn(this.line);
    return this.textAt >= this.rule.from && this.textAt <= this.rule.to;
  }

  /** Go past the indentation, up to `columns` of it. */
  skip(columns: number): void {
    for (let left = Math.min(columns, this.indent); left > 0; ) {
      const width = this.line[this.at] === "\t" ? 4 - (this.column % 4) : 1;
      const taken = Math.min(width, left);
      left -= taken;
      this.column += taken;
      this.cut = taken < width;
      if (!this.cut) this.at++;
    }
  }

  /** Go past the first `length` characters of the text. */
  take(length: number): void {
    this.at = this.textAt + length;
    this.column = this.textColumn + length;
    this.cut = false;
    this.findText();
  }

  get text(): string {
    return this.line.slice(this.textAt);
  }

  /** What is left of the line, its indentation included. */
  get rest(): string {
    if (!this.cut) return this.line.slice(this.at);
    return " ".repeat(4 - (this.column % 4)) + this.line.slice(this.at + 1);
  }
}

/** Between which places of `line` a rule can begin. Read once, since a line may have as many places to look at as marks. */
function ruleIn(line: string): { from: number; to: number } {
  const mark = trimEnd(line).at(-1);
  let from = line.length;
  let to = -1;
  if (mark === "-" || mark === "*" || mark === "_") {
    for (let marks = 0; from > 0 && (isSpace(line[from - 1]) || line[from - 1] === mark); from--) {
      if (line[from - 1] === mark && ++marks === 3) to = from - 1;
    }
  }
  return { from, to };
}

/** A quote, a list item or the whole text, with the first line it is written on and the last. */
type Container = {
  tag: "blockquote" | "li" | "text";
  /** The column that what is in an item is written from. */
  offset: number;
  blocks: Block[];
  first: number;
  last: number;
};

type List = {
  tag: "ul" | "ol";
  /** What tells a list from the one after it: its bullet, or what follows its numbers. */
  kind: string;
  start: number;
  items: Container[];
};

type Leaf = {
  tag: "p" | "pre" | "hr" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  lines: string[];
  first: number;
  last: number;
  /** What fenced code is closed by, how far its fence is indented, and the language it names. */
  fence?: { closing: RegExp; indent: number; lang: string };
};

type Block = Container | List | Leaf;

const HEADING = /(#{1,6})(?:[ \t]+(.*))?$/sy;
const UNDERLINE = /(=+|-+)[ \t]*$/y;
const FENCE = /(`{3,}(?=[^`]*$)|~{3,})(.*)$/sy;
const QUOTE = />/y;
const ITEM = /(?:([-+*])|(\d{1,9})([.)]))(?=[ \t]|$)/y;
/** An item that ends a paragraph: no empty one, and none whose number may have wrapped to the start of a line. */
const ENDING_ITEM = /(?:[-+*]|0*1[.)])[ \t]+[^ \t]/y;

/** The elements `source`, a Markdown text, is drawn as. */
export function parseMarkdown(source: string): MarkdownNode[] {
  const reader = new BlockReader();
  // The line break at the end ends the last line, and begins none.
  const lines = source.replace(/(?:\r\n|\r|\n)$/, "").split(/\r\n|\r|\n/);
  for (const line of lines) reader.read(new Line(line));
  return reader.blocks.map(drawn);
}

/**
 * Reads a text line by line. A line goes on with the containers that are open as far as it has their
 * marks or indentation, begins the blocks it has the marks of, and is text of the last one.
 */
class BlockReader {
  private readonly whole = this.container("text");
  /** The containers that are open, each in the one before it. */
  private readonly open = [this.whole];
  /** The paragraph or the code that is open in the last of them. */
  private leaf: Leaf | undefined;
  /** How many of `open` the line is in. */
  private depth = 1;
  private lines = 0;

  get blocks(): readonly Block[] {
    return this.whole.blocks;
  }

  read(line: Line): void {
    this.lines++;
    const quoted = this.goOn(line);
    const written = this.readCode(line) ?? this.readBlocks(line);
    for (const container of this.open.slice(0, written ? this.open.length : quoted)) {
      container.last = this.lines;
    }
  }

  /** Has the line go on with the containers it is in, and says how many are written on even if nothing follows. */
  private goOn(line: Line): number {
    let quoted = 0;
    for (this.depth = 1; this.depth < this.open.length; this.depth++) {
      const { tag, offset, blocks } = this.inner(1);
      if (tag === "blockquote") {
        if (line.indent > 3 || !line.match(QUOTE)) break;
        line.take(1);
        line.skip(1);
        quoted = this.depth + 1;
      } else {
        // An item that begins with a blank line ends at the second one.
        if (line.blank ? blocks.length === 0 : line.indent < offset) break;
        line.skip(line.blank ? line.indent : offset);
      }
    }
    return quoted;
  }

  /** Whether the line is written on, if it is one of the code that is open. */
  private readCode(line: Line): boolean | undefined {
    const code = this.leaf;
    if (code?.tag !== "pre" || this.depth < this.open.length) return undefined;
    if (!code.fence && line.indent < 4 && !line.blank) return undefined;
    const written = code.fence !== undefined || !line.blank;
    if (written) code.last = this.lines;
    if (code.fence && line.indent < 4 && line.match(code.fence.closing)) {
      this.leaf = undefined;
      return true;
    }
    line.skip(code.fence?.indent ?? 4);
    code.lines.push(line.rest);
    return written;
  }

  private readBlocks(line: Line): boolean {
    if (this.leaf?.tag === "pre") this.close();
    let begun = this.begin(line);
    const written = begun !== undefined || !line.blank;
    while (begun === "container") begun = this.begin(line);
    if (begun === "leaf") return true;
    if (line.blank) {
      if (!written) this.close();
    } else if (this.leaf) {
      // Without the marks of the containers it is in, the line still goes on with the paragraph.
      this.leaf.lines.push(line.text);
      this.leaf.last = this.lines;
    } else {
      this.leaf = this.addLeaf("p", [line.text]);
    }
    return written;
  }

  /** Begins the block whose mark the line has next. A leaf takes the rest of the line. */
  private begin(line: Line): "container" | "leaf" | undefined {
    if (line.blank) return undefined;
    if (line.indent > 3) {
      if (this.leaf) return undefined;
      line.skip(4);
      this.leaf = this.addLeaf("pre", [line.rest]);
      return "leaf";
    }
    const paragraph = this.depth === this.open.length ? this.leaf : undefined;

    const heading = line.match(HEADING);
    if (heading) {
      const [, marks = "", text = ""] = heading;
      const closed = trimEnd(text).replace(/(^|[ \t])#+$/, "");
      this.addLeaf(`h${marks.length}` as Leaf["tag"], [closed]);
      return "leaf";
    }

    const fence = line.match(FENCE);
    if (fence) {
      const [, mark = "", info = ""] = fence;
      const closing = new RegExp(`${mark[0]}{${mark.length},}[ \\t]*$`, "y");
      const lang = unescaped(info.trim().split(/\s/)[0] ?? "");
      this.leaf = this.addLeaf("pre", [], { closing, indent: line.indent, lang });
      return "leaf";
    }

    const underline = paragraph && line.match(UNDERLINE);
    if (underline) {
      paragraph.tag = underline[1]?.startsWith("=") ? "h1" : "h2";
      paragraph.last = this.lines;
      this.leaf = undefined;
      return "leaf";
    }

    if (line.isRule) {
      this.addLeaf("hr");
      return "leaf";
    }

    if (this.depth > MAX_NESTING) return undefined;

    if (line.match(QUOTE)) {
      const quote = this.container("blockquote");
      this.add(quote);
      this.enter(quote);
      line.take(1);
      line.skip(1);
      return "container";
    }

    const item = line.match(ITEM);
    if (item && (!paragraph || line.match(ENDING_ITEM))) {
      const [marker, bullet, number, delimiter = ""] = item;
      const column = line.indent + marker.length;
      line.take(marker.length);
      const pad = line.blank || line.indent > 4 ? 1 : line.indent;
      line.skip(pad);
      this.addItem(bullet ?? delimiter, Number(number ?? 1), column + pad);
      return "container";
    }
    return undefined;
  }

  /** The container the line is in, or the one `further` in. */
  private inner(further = 0): Container {
    return this.open[this.depth - 1 + further] ?? this.whole;
  }

  /** Closes what the line is not in. */
  private close(): void {
    this.open.length = this.depth;
    this.leaf = undefined;
  }

  private add(block: Block): void {
    this.close();
    this.inner().blocks.push(block);
  }

  private addLeaf(tag: Leaf["tag"], lines: string[] = [], fence?: Leaf["fence"]): Leaf {
    const leaf: Leaf = { tag, lines, first: this.lines, last: this.lines, ...(fence && { fence }) };
    this.add(leaf);
    return leaf;
  }

  private addItem(kind: string, start: number, offset: number): void {
    const item = this.container("li", offset);
    const before = this.inner().blocks.at(-1);
    if (before && "items" in before && before.kind === kind) {
      this.close();
      before.items.push(item);
    } else this.add({ tag: /[-+*]/.test(kind) ? "ul" : "ol", kind, start, items: [item] });
    this.enter(item);
  }

  private container(tag: Container["tag"], offset = 0): Container {
    return { tag, offset, blocks: [], first: this.lines, last: this.lines };
  }

  private enter(container: Container): void {
    this.open.push(container);
    this.depth++;
  }
}

/** Whether a blank line sets two of `blocks` apart. */
function apart(blocks: readonly Block[]): boolean {
  const ends = (block: Block): readonly { first: number; last: number }[] =>
    "items" in block ? block.items : [block];
  return blocks.some((block, i) => {
    const before = blocks[i - 1];
    return before && (ends(block)[0]?.first ?? 0) > (ends(before).at(-1)?.last ?? 0) + 1;
  });
}

function drawn(block: Block): MarkdownElement {
  if ("items" in block) {
    const { tag, start, items } = block;
    const loose = apart(items) || items.some(({ blocks }) => apart(blocks));
    const children = items.map(({ blocks }): MarkdownElement => {
      const inside = blocks.map(drawn);
      return {
        tag: "li",
        children: loose ? inside : inside.flatMap((el) => (el.tag === "p" ? el.children : [el])),
      };
    });
    return { tag, ...(start !== 1 && { attrs: { start: String(start) } }), children };
  }
  if ("blocks" in block) return { tag: "blockquote", children: block.blocks.map(drawn) };
  const { tag, lines, first, last, fence } = block;
  if (tag !== "pre") return { tag, children: parseInline(trimEnd(lines.join("\n"))) };
  // The blank lines after indented code are not a part of it.
  const written = fence ? lines : lines.slice(0, last - first + 1);
  const code: MarkdownElement = {
    tag: "code",
    children: written.length > 0 ? [written.join("\n")] : [],
  };
  if (fence?.lang) code.attrs = { "data-lang": fence.lang };
  return { tag, children: [code] };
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
    if (next > i) pieces.push(plain(c === "\n" ? trimEnd(before) : before));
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
        const padded = code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code);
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
  const apartFrom = (outside: string): boolean =>
    PUNCTUATION.test(outside) || EAST_ASIAN.test(outside);
  const leads = (inside: string, outside: string): boolean =>
    /\S/.test(inside) && (!punctuation(inside) || /\s/.test(outside) || apartFrom(outside));
  const left = leads(after, before);
  const right = leads(before, after);
  const within = left && right && mark === "_";
  return {
    mark,
    count: length,
    length,
    opens: left && (!within || apartFrom(before)),
    closes: right && (!within || apartFrom(after)),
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
  if (written === undefined) return undefined;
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

/** How deep parentheses nest in a target. A limit keeps a text of links that never end from being read to its end for each. */
const MAX_PARENTHESES = 32;

/** The target at `at` that is not in angle brackets: up to a space, or to a `)` it did not open. One it opened has to be closed. */
function bareDestination(text: string, at: number): string | undefined {
  let open = 0;
  let end = at;
  for (; end < text.length; end++) {
    const c = text[end] ?? "";
    if (c <= " " || (c === ")" && open === 0)) break;
    if (c === "(" && ++open > MAX_PARENTHESES) return undefined;
    if (c === ")") open--;
    else if (c === "\\" && ESCAPABLE.test(text[end + 1] ?? "")) end++;
  }
  return open === 0 ? text.slice(at, end) : undefined;
}
