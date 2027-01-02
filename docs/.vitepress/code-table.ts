import type { MarkdownRenderer } from "vitepress";
import { codeSpans, markedTableRows, specDirs, type Token } from "./spec-index";

const CODE = /^[EW]\d{4}$/;
const START = "<!-- codes:start -->";
const END = "<!-- codes:end -->";
/** The page of the spec with the table, and the chapter whose other pages explain the codes. */
const TABLE = "diagnostics.md";
const CHAPTER = "errors";

/** The longest entry of a code, in bytes: `kumiki explain` prints it whole. */
const MAX_ENTRY = 2048;

/** A code, the kinds it names, and where it is explained: from the table's page, as it links. */
type Entry = { code: string; kinds: string; target: string | undefined };

const kindsOf = (cell: Token | undefined) =>
  codeSpans(cell)
    .map((kind) => `\`${kind}\``)
    .join(" ") || "no kind";

/** The sections of a page that a code heads, with the size of each. */
function sections(
  md: MarkdownRenderer,
  page: string,
  source: string,
): (Entry & { size: number })[] {
  const lines = source.split("\n");
  const tokens = md.parse(source, {});
  const headings = tokens.flatMap((token, i) => {
    const content = tokens[i + 1];
    return token.type === "heading_open" && content ? [{ token, content }] : [];
  });
  return headings.flatMap(({ token, content }, i) => {
    const code = content.content.split(" ")[0] ?? "";
    if (!CODE.test(code)) return [];
    const next = headings.slice(i + 1).find((h) => h.token.tag <= token.tag);
    const text = lines.slice(token.map?.[0], next?.token.map?.[0]).join("\n");
    return [
      {
        code,
        kinds: kindsOf(content),
        target: `./${page}#${token.attrGet("id")}`,
        size: Buffer.byteLength(text),
      },
    ];
  });
}

/** What keeps the table of one spec from listing each code its chapter explains once, as it does. */
function tableProblems(
  md: MarkdownRenderer,
  table: string,
  explained: readonly (Entry & { size: number })[],
): string[] {
  const rows = markedTableRows(md.parse(table, {}), START, END);
  if (!rows) return [`no code table between ${START} and ${END}`];
  const listed = rows.map(([cell, kinds]): Entry => {
    const link = cell.children?.find((c) => c.type === "link_open")?.attrGet("href");
    return {
      code: md.utils.unescapeAll(cell.content.replace(/^\[([^\]]*)\].*$/, "$1")),
      kinds: kindsOf(kinds),
      target: link ? md.normalizeLinkText(link) : undefined,
    };
  });
  const problems = explained
    .filter(({ size }) => size > MAX_ENTRY)
    .map(({ code, size }) => `${code} is explained in ${size} bytes, over the ${MAX_ENTRY} it has`);
  for (const code of new Set([...explained, ...listed].map((e) => e.code))) {
    const [section, ...otherSections] = explained.filter((e) => e.code === code);
    const [row, ...otherRows] = listed.filter((e) => e.code === code);
    if (!section) problems.push(`${code} has a row, and no page explains it`);
    else if (!row) problems.push(`${code} is explained at ${section.target} and has no row`);
    else if (otherSections.length > 0) problems.push(`${code} is explained more than once`);
    else if (otherRows.length > 0) problems.push(`${code} has more than one row`);
    else if (row.target !== section.target) {
      problems.push(`${code}'s row links to ${row.target ?? "nothing"}, not to ${section.target}`);
    } else if (row.kinds !== section.kinds) {
      problems.push(`${code}'s row has ${row.kinds}, and its section ${section.kinds}`);
    }
  }
  return problems;
}

/**
 * Each locale's table of codes has one row for each code its errors chapter explains, linked to the
 * explanation and naming the same kinds, and no explanation is too long to print whole.
 */
export function codeTableProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  return specDirs(locales).flatMap((dir) => {
    const chapter = `${dir}/${CHAPTER}/`;
    const explained = pages
      .filter((page) => page.startsWith(chapter) && page !== `${chapter}${TABLE}`)
      .flatMap((page) => sections(md, page.slice(chapter.length), read(page)));
    return tableProblems(md, read(`${chapter}${TABLE}`), explained).map(
      (problem) => `${chapter}${TABLE}: ${problem}`,
    );
  });
}
