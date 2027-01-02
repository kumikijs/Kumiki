import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { type DocRoots, docRoots } from "./docs-roots.ts";
import { escapeRegExp } from "./text.ts";

// The spec the CLI ships with: its pages (`kumiki spec`), a section of one, a search over them all,
// and one diagnostic's entry (`kumiki explain`). The MCP server answers with the same functions.

/** A heading of a page, with the text up to the next heading. */
type Section = {
  /** The part after `#` in a link to it. */
  id: string;
  /** `1.6.2`, for a heading that is numbered. */
  number: string;
  /** The heading as it reads, without its number, its id and its code spans' backticks. */
  title: string;
  depth: number;
  /** The lines of the heading and of the text up to the next heading, in the page's. */
  start: number;
  end: number;
};

type Page = { doc: string; lines: string[]; sections: Section[] };

/** A page or a section to print, or why there is none. */
export type SpecAnswer = { text: string } | { unknown: string };

const HEADING = /^(#{1,6}) +(.+?) *$/;

/** A line of `doc` with its links to pages of the spec as names `readSpec` takes from anywhere. */
const withNames = (doc: string, line: string): string =>
  line.replace(
    /\]\((?!\w+:|\/)([^)#\s]*\.md)?(#[^)\s]*)?\)/g,
    (link, file: string | undefined, anchor = "") => {
      const page = file ? posix.join(posix.dirname(doc), file.slice(0, -".md".length)) : doc;
      return (file || anchor) && !page.startsWith("../") ? `](${page}${anchor})` : link;
    },
  );

function parsePage(doc: string, text: string): Page {
  const lines = text.split(/\r?\n/);
  const sections: Section[] = [];
  let fence: string | undefined;
  for (const [i, line] of lines.entries()) {
    const mark = /^ *(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (fence === undefined || mark.startsWith(fence))) {
      fence = fence === undefined ? mark : undefined;
      continue;
    }
    if (fence === undefined) lines[i] = withNames(doc, line);
    const heading = fence === undefined ? HEADING.exec(line) : null;
    if (!heading?.[1] || !heading[2]) continue;
    const [, hashes, written] = heading;
    const id = / *\{#([^}]+)\}$/.exec(written);
    const named = id ? written.slice(0, id.index) : written;
    const number = /^\d+(?:\.\d+)+(?= )/.exec(named)?.[0] ?? "";
    const previous = sections.at(-1);
    if (previous) previous.end = i;
    sections.push({
      id: id?.[1] ?? "",
      number,
      title: named.slice(number.length).replaceAll("`", "").trim(),
      depth: hashes.length,
      start: i,
      end: lines.length,
    });
  }
  return { doc, lines, sections };
}

/** Every page, in the order the spec numbers them, and those without a number after, by name. */
function readPages(roots: DocRoots): Page[] {
  if (!existsSync(roots.spec)) return [];
  const pages = readdirSync(roots.spec, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const doc = f.slice(0, -".md".length).replaceAll("\\", "/");
      return parsePage(doc, readFileSync(join(roots.spec, f), "utf8"));
    });
  const compare = new Intl.Collator("en", { numeric: true }).compare;
  const number = (p: Page) => p.sections[0]?.number ?? "";
  return pages.sort(
    (a, b) =>
      Number(number(a) === "") - Number(number(b) === "") ||
      compare(number(a), number(b)) ||
      compare(a.doc, b.doc),
  );
}

export function specDocs(roots: DocRoots = docRoots()): string[] {
  return readPages(roots).map((p) => p.doc);
}

// A directory that is not there reads as one with nothing in it. These say so instead, so that a
// mistyped KUMIKI_SPEC_DIR or a build without its copies is not answered as "no such entry".

/** Why there is no spec to read, or `null` when there is. */
export function missingSpec(roots: DocRoots = docRoots()): string | null {
  return specDocs(roots).length > 0 ? null : `found no spec pages in ${roots.spec}`;
}

/** Why there is no entry of any diagnostic to read, or `null` when there is. */
export function missingCatalog(roots: DocRoots = docRoots()): string | null {
  const missing = missingSpec(roots);
  if (missing !== null) return missing;
  return existsSync(join(roots.spec, ERRORS)) ? null : `found no ${ERRORS} pages in ${roots.spec}`;
}

const headingOf = ({ number, title }: Section): string => `${number} ${title}`.trim();

const linkTo = (page: Page, { id }: Section): string => (id ? `${page.doc}#${id}` : page.doc);

/** Rows of cells, each column as wide as its widest cell, the last one as it is. */
function aligned(rows: readonly (readonly string[])[]): string[] {
  const widths = rows.reduce<number[]>(
    (w, row) => row.map((cell, i) => Math.max(w[i] ?? 0, cell.length)),
    [],
  );
  return rows.map((row) =>
    row
      .map((cell, i) => cell.padEnd(widths[i] ?? 0))
      .join("  ")
      .trimEnd(),
  );
}

const sizeOf = (lines: readonly string[]): string => {
  const bytes = Buffer.byteLength(lines.join("\n"));
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
};

const pageRows = (pages: readonly Page[]): string[] =>
  aligned(
    pages.map((p) => [
      `  ${p.doc}`,
      sizeOf(p.lines),
      ...p.sections.slice(0, 1).map((first) => headingOf(first)),
    ]),
  );

/** One line per page: its name, its size and its title. */
export function specPages(roots: DocRoots = docRoots()): string {
  return pageRows(readPages(roots))
    .map((row) => row.trimStart())
    .join("\n");
}

/** What `kumiki spec` prints. */
export function specListing(roots: DocRoots = docRoots()): string {
  return [
    "The Kumiki spec this CLI ships with.",
    "",
    ...aligned([
      ["  kumiki spec language/types", "one page"],
      ["  kumiki spec language/types --outline", "its headings"],
      ["  kumiki spec language/types refinement", "one section, by its number, heading or id"],
      ["  kumiki spec --search form validation", "the sections with all of these words"],
      ["  kumiki explain E0201", "one diagnostic"],
    ]),
    "",
    ...pageRows(readPages(roots)),
    "",
    "They are the Markdown files in:",
    `  ${roots.spec}`,
    "",
  ].join("\n");
}

/** Text as names are compared: without case, code spans and runs of spaces. */
const plain = (s: string): string =>
  s.toLowerCase().replaceAll("`", "").replace(/\s+/g, " ").trim();

/** A page as a command line, a link of the spec or a path in the repository names it. */
function pageName(written: string): string {
  return plain(written)
    .replace(/^(?:\.{0,2}\/)+/, "")
    .replace(/^docs\/(?:ja\/)?spec\//, "")
    .replace(/\.md$/, "")
    .replace(/\/+$/, "");
}

/** A section, and the ones below it. */
function withBelow({ sections }: Page, section: Section): Section[] {
  const at = sections.indexOf(section);
  const next = sections.findIndex((s, i) => i > at && s.depth <= section.depth);
  return sections.slice(at, next === -1 ? undefined : next);
}

/** The lines of a section with those of the sections below it. */
const wholeOf = (page: Page, section: Section): string[] =>
  page.lines.slice(section.start, withBelow(page, section).at(-1)?.end);

const printed = (lines: readonly string[]): string => `${lines.join("\n").trimEnd()}\n`;

const list = (rows: readonly string[]): string => rows.map((row) => `\n  ${row}`).join("");

function outlineRows(page: Page, sections: readonly Section[] = page.sections): string[] {
  return aligned(
    sections.map((s) => [
      `${"  ".repeat(s.depth - 1)}${headingOf(s)}`,
      s.id && `#${s.id}`,
      sizeOf(wholeOf(page, s)),
    ]),
  );
}

/** `lines`, which are those of `sections`, unless an outline of them is what fits in `limit`. */
function wholeOrOutline(
  page: Page,
  sections: readonly Section[],
  lines: readonly string[],
  limit: number,
): string {
  const whole = printed(lines);
  if (whole.length <= limit || sections.length < 2) return whole;
  const why = `This is the outline of ${page.doc}, whose ${sizeOf(lines)} are too long for one answer. Read a section of it, by its number, its heading or its id.`;
  return printed([why, "", ...outlineRows(page, sections)]);
}

/** The section of `page` that `wanted` names by its id, its number or its heading. */
function findSection(page: Page, wanted: string): Section | undefined {
  const name = plain(wanted).replace(/^[#§]/, "");
  const { sections } = page;
  return (
    sections.find((s) => s.id.toLowerCase() === name) ??
    sections.find((s) => s.number === name) ??
    sections.find((s) => plain(s.title) === name) ??
    only(sections.filter((s) => plain(s.title).includes(name)))
  );
}

const only = <T>(found: readonly T[]): T | undefined => (found.length === 1 ? found[0] : undefined);

/**
 * What `kumiki spec <doc> [section]` prints. `doc` is a page (`language/types`), a path or a link
 * to one, with the section after a `#` if it has one, a chapter (`language`), which answers with its
 * pages, or the last part of a page's name (`binding`) where no other page has it, or no other
 * that has it has the section. What has more than `limit` characters answers with its outline.
 */
export function readSpec(
  doc: string,
  {
    section,
    outline = false,
    limit = Number.POSITIVE_INFINITY,
  }: { section?: string | undefined; outline?: boolean | undefined; limit?: number } = {},
  roots: DocRoots = docRoots(),
): SpecAnswer {
  const [written = "", anchor] = doc.split("#");
  const wanted = section ?? anchor;
  const name = pageName(written);
  const pages = readPages(roots);
  const exact = pages.find((p) => p.doc === name);
  const chapter = exact ? [] : pages.filter((p) => p.doc.startsWith(`${name}/`));
  if (chapter.length > 0 && !wanted) return { text: printed(pageRows(chapter)) };
  const near = [...chapter, ...pages.filter((p) => p.doc.split("/").at(-1) === name)];
  const page =
    exact ?? only(near) ?? (wanted ? only(near.filter((p) => findSection(p, wanted))) : undefined);
  if (!page) {
    return {
      unknown:
        near.length > 0
          ? `"${doc}" names no single page. Pages:${list(near.map((p) => p.doc))}`
          : `no spec page named "${doc}". \`kumiki spec\` lists them, and \`kumiki spec --search <words>\` finds a section.`,
    };
  }
  if (!wanted) {
    return {
      text: outline
        ? printed(outlineRows(page))
        : wholeOrOutline(page, page.sections, page.lines, limit),
    };
  }
  const found = findSection(page, wanted);
  if (!found) {
    return {
      unknown: `no section "${wanted}" in ${page.doc}. Sections:${list(outlineRows(page))}`,
    };
  }
  return { text: wholeOrOutline(page, withBelow(page, found), wholeOf(page, found), limit) };
}

const ERRORS = "errors";
const CODE = /^[EW]\d{4}$/i;

/** The entry of a diagnostic in the spec, in either case. `null` when it has none. */
export function explain(code: string, roots: DocRoots = docRoots()): string | null {
  if (!CODE.test(code)) return null;
  const id = code.toLowerCase();
  for (const page of readPages(roots)) {
    const entry = page.doc.startsWith(`${ERRORS}/`) && page.sections.find((s) => s.id === id);
    if (entry) return printed(wholeOf(page, entry));
  }
  return null;
}

/** Why `explain` has nothing for `code`. */
export function unexplained(code: string): string {
  return CODE.test(code)
    ? `no entry for ${code.toUpperCase()} in the spec`
    : `"${code}" is not a diagnostic code such as E0201 or W0212`;
}

/** The most sections a search answers with, and the longest text it quotes from one. */
const MAX_HITS = 20;
const MAX_EXCERPT = 160;

/** Where a word starts as `word` does: `route` is in `routes` and not in `subroute`. */
const startOf = (word: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}`, "iu");

const singular = (name: string): string => name.replace(/s$/, "");

/**
 * How well a section answers a search for `query`: what its own heading says counts before what the
 * page's does, and both before the text. Zero when one of the words is in none of them.
 */
function rank(page: Page, section: Section, query: string, words: readonly RegExp[]): number {
  const inAll = (text: string): boolean => words.every((w) => w.test(text));
  const pageNamed = `${page.doc} ${page.sections[0]?.title ?? ""}`;
  const title = plain(section.title);
  const text = page.lines.slice(section.start, section.end).join("\n");
  if (!inAll(`${pageNamed}\n${text}`)) return 0;
  const names = [title, section.id.toLowerCase()];
  const isPage = section === page.sections[0];
  const has = (text: string): number => words.filter((w) => w.test(text)).length;
  let score = page.doc.startsWith(`${ERRORS}/`) ? 1 : 5;
  if (names.includes(query)) score += 60;
  else if (names.some((n) => singular(n) === singular(query))) score += 40;
  else if (inAll(title)) score += 20;
  if (isPage && inAll(pageNamed)) score += 30;
  score += 4 * has(title) + 2 * has(pageNamed) + (inAll(text) ? 2 : 0);
  return score;
}

/** The first line of a section that has one of the words, prose before code, links as their text. */
function excerpt(page: Page, section: Section, words: readonly RegExp[]): string {
  const prose: string[] = [];
  const code: string[] = [];
  let into = prose;
  for (const line of page.lines.slice(section.start + 1, section.end)) {
    if (line.startsWith("```")) into = into === prose ? code : prose;
    else if (/[\p{L}\p{N}]/u.test(line) && !line.startsWith("<!--")) {
      into.push(line.trim().replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"));
    }
  }
  const lines = [...prose, ...code];
  const line = lines.find((l) => words.some((w) => w.test(l))) ?? lines[0] ?? "";
  if (line.length <= MAX_EXCERPT) return line;
  const first = Math.min(...words.map((w) => line.search(w)).filter((at) => at >= 0));
  const from = Number.isFinite(first) ? Math.max(0, first - MAX_EXCERPT / 2) : 0;
  const to = from + MAX_EXCERPT;
  return `${from > 0 ? "…" : ""}${line.slice(from, to).trim()}${to < line.length ? "…" : ""}`;
}

/** What `kumiki spec --search <words>` prints: the sections that have every word, the best first. */
export function searchSpec(words: string, roots: DocRoots = docRoots()): string {
  const query = plain(words);
  const starts = query.split(" ").filter(Boolean).map(startOf);
  if (starts.length === 0) return "Give a word to search for.\n";
  const hits = readPages(roots)
    .flatMap((page) => page.sections.map((section) => ({ page, section })))
    .map((hit) => ({ ...hit, score: rank(hit.page, hit.section, query, starts) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score);
  if (hits.length === 0) return `No section has all of these words: ${query}\n`;
  const shown = hits
    .slice(0, MAX_HITS)
    .flatMap(({ page, section }) => [
      `${linkTo(page, section)}  ${headingOf(section)}`,
      `    ${excerpt(page, section, starts)}`,
    ]);
  const more = hits.length - MAX_HITS;
  return printed(more > 0 ? [...shown, `${more} more have them: add a word.`] : shown);
}
