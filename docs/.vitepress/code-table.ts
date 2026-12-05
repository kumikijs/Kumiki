import type { MarkdownRenderer } from "vitepress";

type Token = ReturnType<MarkdownRenderer["parse"]>[number];

const CODE = /^[EW]\d{4}$/;
const START = "<!-- codes:start -->";
const END = "<!-- codes:end -->";
const ERRORS = "./errors.md";

/** A code and where it points: the anchor of its section, or the link of its row. */
type Entry = { code: string; target: string | undefined };

/** The `###` sections an errors page heads with a code, at the anchors the site gives them. */
function sections(tokens: Token[]): Entry[] {
  return tokens.flatMap((token, i) => {
    const code = tokens[i + 1]?.content.split(" ")[0] ?? "";
    if (token.type !== "heading_open" || token.tag !== "h3" || !CODE.test(code)) return [];
    return [{ code, target: `${ERRORS}#${token.attrGet("id")}` }];
  });
}

/** The first cell of each body row between the code-table markers, or undefined without the markers. */
function firstCells(tokens: Token[]): Token[] | undefined {
  const isMarker = (token: Token, marker: string) =>
    token.type === "html_block" && token.content.includes(marker);
  const start = tokens.findIndex((t) => isMarker(t, START));
  const end = tokens.findIndex((t, i) => i > start && isMarker(t, END));
  if (start < 0 || end < 0) return undefined;
  return tokens.slice(start, end).flatMap((t, i, table) => {
    const cell = table[i + 1];
    return t.type === "td_open" && table[i - 1]?.type === "tr_open" && cell ? [cell] : [];
  });
}

function byCode(entries: Entry[]): Map<string, Entry[]> {
  const grouped = new Map<string, Entry[]>();
  for (const e of entries) grouped.set(e.code, [...(grouped.get(e.code) ?? []), e]);
  return grouped;
}

/** What keeps one spec index's code table from listing each code its errors page documents once. */
function tableProblems(md: MarkdownRenderer, index: string, errors: string): string[] {
  const cells = firstCells(md.parse(index, {}));
  if (!cells) return [`no code table between ${START} and ${END}`];
  const problems: string[] = [];
  const rows: Entry[] = [];
  for (const cell of cells) {
    const text = cell.children?.flatMap((c) => (c.type === "text" ? [c.content] : [])).join("");
    if (text && CODE.test(text)) {
      // markdown-it percent-encodes a link; an anchor is matched as its heading's id is written.
      const href = cell.children?.find((c) => c.type === "link_open")?.attrGet("href");
      rows.push({ code: text, target: href ? md.normalizeLinkText(href) : undefined });
    } else problems.push(`a row of the code table names no code: ${cell.content}`);
  }
  const documented = byCode(sections(md.parse(errors, {})));
  const listed = byCode(rows);
  for (const [code, found] of documented) {
    if (found.length > 1) problems.push(`${code} is the code of ${found.length} sections`);
    if (!listed.has(code)) problems.push(`${code} has a section in errors.md and no row`);
  }
  for (const [code, found] of listed) {
    if (found.length > 1) problems.push(`${code} has ${found.length} rows`);
    const anchors = documented.get(code)?.map((s) => s.target);
    if (!anchors) {
      problems.push(`${code} has a row and no section in errors.md`);
      continue;
    }
    for (const row of found.filter((r) => !anchors.includes(r.target))) {
      problems.push(`${code}'s row links to ${row.target ?? "nothing"}, not to ${anchors[0]}`);
    }
  }
  return problems;
}

/** The directory a locale keeps its spec in: the root locale's at `spec/`, any other's under its key. */
const specDir = (locale: string) => (locale === "root" ? "spec" : `${locale}/spec`);

/**
 * Each locale's spec index lists, in its code table, one row per code its `errors.md` gives a
 * section, linked to that section. `read` answers a page's source by its path under the site.
 */
export function codeTableProblems(
  md: MarkdownRenderer,
  locales: readonly string[],
  read: (page: string) => string,
): string[] {
  return locales
    .map(specDir)
    .flatMap((dir) =>
      tableProblems(md, read(`${dir}/index.md`), read(`${dir}/errors.md`)).map(
        (problem) => `${dir}/index.md: ${problem}`,
      ),
    );
}
