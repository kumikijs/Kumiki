import type { MarkdownRenderer } from "vitepress";
import { codeSpans, markedTableRows, specDirs, type Token } from "./spec-index";

const CODE = /^[EW]\d{4}$/;
const START = "<!-- codes:start -->";
const END = "<!-- codes:end -->";
const ERRORS = "./errors.md";

/**
 * A code, where it points (the anchor of its section, or the link of its row), and the kinds it
 * names in code spans (its section's heading, or its row's Kind cell).
 */
type Entry = { code: string; target: string | undefined; kinds: string[] };

/** The `###` sections an errors page heads with a code, at the anchors the site gives them. */
function sections(tokens: Token[]): Entry[] {
  return tokens.flatMap((token, i) => {
    const heading = tokens[i + 1];
    const code = heading?.content.split(" ")[0] ?? "";
    if (token.type !== "heading_open" || token.tag !== "h3" || !CODE.test(code)) return [];
    return [{ code, target: `${ERRORS}#${token.attrGet("id")}`, kinds: codeSpans(heading) }];
  });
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
  const table = markedTableRows(md.parse(index, {}), START, END);
  if (!table) return [`no code table between ${START} and ${END}`];
  const problems: string[] = [];
  const rows: Entry[] = [];
  for (const [cell, kind] of table) {
    if (!cell) continue;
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
  return specDirs(locales).flatMap((dir) =>
    tableProblems(md, read(`${dir}/index.md`), read(`${dir}/errors.md`)).map(
      (problem) => `${dir}/index.md: ${problem}`,
    ),
  );
}
