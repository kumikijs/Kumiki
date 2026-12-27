import type { MarkdownRenderer } from "vitepress";
import { codeSpans, markedTableRows, specDirs, type Token } from "./spec-index";

const START = "<!-- examples:start -->";
const END = "<!-- examples:end -->";
const EXAMPLE = /^[^/\s]+\.kumiki$/;

/** The file a row's Example cell names: one code span holding a `.kumiki` file name, alone. */
function named(cell: Token): string | undefined {
  const parts = cell.children?.filter((c) => c.type !== "text" || c.content.trim() !== "") ?? [];
  const [span] = codeSpans(cell);
  return parts.length === 1 && span !== undefined && EXAMPLE.test(span) ? span : undefined;
}

/** What keeps one spec index's examples table from listing each example once. */
function tableProblems(md: MarkdownRenderer, index: string, examples: readonly string[]): string[] {
  const table = markedTableRows(md.parse(index, {}), START, END);
  if (!table) return [`no examples table between ${START} and ${END}`];
  const problems: string[] = [];
  const rows = new Map<string, number>();
  for (const [cell] of table) {
    const file = named(cell);
    if (file) rows.set(file, (rows.get(file) ?? 0) + 1);
    else problems.push(`a row of the examples table names no example: ${cell.content}`);
  }
  const onDisk = new Set(examples);
  for (const [file, count] of rows) if (count > 1) problems.push(`${file} has ${count} rows`);
  for (const file of examples) {
    if (!rows.has(file)) problems.push(`${file} is an example and has no row`);
  }
  for (const file of rows.keys()) {
    if (!onDisk.has(file)) problems.push(`${file} has a row and is no example`);
  }
  return problems;
}

/**
 * Each locale's spec index lists, in its examples table, one row per example, naming the file in
 * a code span. `examples` are the file names of the examples, `locales` the site's locale config,
 * and `read` answers a page's source by its path under the site.
 */
export function exampleTableProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  read: (page: string) => string,
  examples: readonly string[],
): string[] {
  return specDirs(locales).flatMap((dir) =>
    tableProblems(md, read(`${dir}/index.md`), examples).map(
      (problem) => `${dir}/index.md: ${problem}`,
    ),
  );
}

/** Each number more than one example's file name starts with, and the files that share it. */
export function repeatedNumbers(examples: readonly string[]): string[] {
  const byNumber = new Map<string, string[]>();
  for (const file of examples) {
    const number = file.slice(0, file.indexOf("-"));
    byNumber.set(number, [...(byNumber.get(number) ?? []), file]);
  }
  return [...byNumber].flatMap(([number, files]) =>
    files.length > 1 ? [`${number} is the number of ${files.join(" and ")}`] : [],
  );
}
