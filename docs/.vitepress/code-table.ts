import type { MarkdownRenderer } from "vitepress";

type Token = ReturnType<MarkdownRenderer["parse"]>[number];

const CODE = /^[EW]\d{4}$/;
const START = "<!-- codes:start -->";
const END = "<!-- codes:end -->";
const ERRORS = "./errors.md";

/**
 * A code, where it points (the anchor of its section, or the link of its row), and the kinds it
 * names in code spans (its section's heading, or its row's Kind cell).
 */
type Entry = { code: string; target: string | undefined; kinds: string[] };

/** The text of an inline token's code spans, in order. */
const codeSpans = (inline: Token | undefined) =>
  inline?.children?.flatMap((c) => (c.type === "code_inline" ? [c.content] : [])) ?? [];

/** The `###` sections an errors page heads with a code, at the anchors the site gives them. */
function sections(tokens: Token[]): Entry[] {
  return tokens.flatMap((token, i) => {
    const heading = tokens[i + 1];
    const code = heading?.content.split(" ")[0] ?? "";
    if (token.type !== "heading_open" || token.tag !== "h3" || !CODE.test(code)) return [];
    return [{ code, target: `${ERRORS}#${token.attrGet("id")}`, kinds: codeSpans(heading) }];
  });
}

/** A body row of the code table: its Code cell and its Kind cell. */
type Row = { code: Token; kind: Token | undefined };

/** Each body row between the code-table markers, or undefined without the markers in that order. */
function bodyRows(tokens: Token[]): Row[] | undefined {
  const isMarker = (token: Token, marker: string) =>
    token.type === "html_block" && token.content.includes(marker);
  const start = tokens.findIndex((t) => isMarker(t, START));
  const end = tokens.findIndex((t, i) => i > start && isMarker(t, END));
  if (start < 0 || end < 0) return undefined;
  const table = tokens.slice(start, end);
  const rows: Row[] = [];
  for (const [i, t] of table.entries()) {
    const cell = table[i + 1];
    const row = rows.at(-1);
    if (t.type !== "td_open" || !cell) continue;
    if (table[i - 1]?.type === "tr_open") rows.push({ code: cell, kind: undefined });
    else if (row && !row.kind) row.kind = cell;
  }
  return rows;
}

function byCode(entries: Entry[]): Map<string, Entry[]> {
  const grouped = new Map<string, Entry[]>();
  for (const e of entries) grouped.set(e.code, [...(grouped.get(e.code) ?? []), e]);
  return grouped;
}

/** Kinds as a heading or a Kind cell writes them. */
const shown = (kinds: string[]) =>
  kinds.length > 0 ? kinds.map((k) => `\`${k}\``).join(" / ") : "no kind";

/**
 * What keeps one spec index's code table from listing each code its errors page documents once,
 * with the kinds its section's heading starts with.
 */
function tableProblems(md: MarkdownRenderer, index: string, errors: string): string[] {
  const table = bodyRows(md.parse(index, {}));
  if (!table) return [`no code table between ${START} and ${END}`];
  const problems: string[] = [];
  const rows: Entry[] = [];
  for (const { code: cell, kind } of table) {
    const text = cell.children?.flatMap((c) => (c.type === "text" ? [c.content] : [])).join("");
    if (text && CODE.test(text)) {
      // markdown-it percent-encodes a link; an anchor is matched as its heading's id is written.
      const href = cell.children?.find((c) => c.type === "link_open")?.attrGet("href");
      const target = href ? md.normalizeLinkText(href) : undefined;
      rows.push({ code: text, target, kinds: codeSpans(kind) });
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
    const headed = documented.get(code);
    if (!headed) {
      problems.push(`${code} has a row and no section in errors.md`);
      continue;
    }
    for (const row of found) {
      const section = headed.find((s) => s.target === row.target);
      if (!section) {
        problems.push(
          `${code}'s row links to ${row.target ?? "nothing"}, not to ${headed[0]?.target}`,
        );
      } else if (row.kinds.length === 0 || row.kinds.some((k, i) => k !== section.kinds[i])) {
        problems.push(
          `${code}'s row names ${shown(row.kinds)}, and its section's heading starts with ${shown(section.kinds)}`,
        );
      }
    }
  }
  return problems;
}

/** The directory a locale keeps its spec in: the root locale's at `spec/`, any other's under its key. */
const specDir = (locale: string) => (locale === "root" ? "spec" : `${locale}/spec`);

/**
 * Each locale's spec index lists, in its code table, one row per code its `errors.md` gives a
 * section, linked to that section and naming the kinds its heading starts with. `locales` is the
 * site's locale config, keyed by locale; a site that configures none serves the root locale alone.
 * `read` answers a page's source by its path under the site.
 */
export function codeTableProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  read: (page: string) => string,
): string[] {
  const keys = Object.keys(locales);
  return (keys.length > 0 ? keys : ["root"])
    .map(specDir)
    .flatMap((dir) =>
      tableProblems(md, read(`${dir}/index.md`), read(`${dir}/errors.md`)).map(
        (problem) => `${dir}/index.md: ${problem}`,
      ),
    );
}
