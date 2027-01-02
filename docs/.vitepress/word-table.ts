import type { WordProp } from "@kumikijs/compiler";
import type { MarkdownRenderer } from "vitepress";
import { codeSpans, markedTableRows, specDirs } from "./spec-index";

const START = "<!-- words:start -->";
const END = "<!-- words:end -->";

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((word) => b.includes(word));

/** `align of row / column`, or `align` alone for a prop of every tile. */
const shown = (prop: string, tiles: readonly string[] = []) =>
  tiles.length > 0 ? `${prop} of ${tiles.join(" / ")}` : prop;

function tableProblems(md: MarkdownRenderer, page: string, props: readonly WordProp[]): string[] {
  const table = markedTableRows(md.parse(page, {}), START, END);
  if (!table) return [`no table of words between ${START} and ${END}`];
  const rows = table.map(([prop, tiles, words]) => ({
    name: shown(codeSpans(prop)[0] ?? prop.content, codeSpans(tiles)),
    words: codeSpans(words),
  }));
  const problems = props.flatMap(({ prop, tiles, words }) => {
    const name = shown(prop, tiles);
    const row = rows.find((r) => r.name === name);
    if (row === undefined) return [`the checker holds ${name} to its words, and it has no row`];
    return sameSet(row.words, words)
      ? []
      : [`${name} has the words ${row.words.join(" ")}, and the checker takes ${words.join(" ")}`];
  });
  const names = new Set(props.map(({ prop, tiles }) => shown(prop, tiles)));
  for (const [i, { name }] of rows.entries()) {
    if (!names.has(name)) problems.push(`${name} has a row, and the checker holds it to no words`);
    else if (rows.findIndex((r) => r.name === name) < i) problems.push(`${name} has two rows`);
  }
  return problems;
}

/** Each locale's `stdlib/props.md` lists, in its table of words, every prop the checker holds to some. */
export function wordTableProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  read: (page: string) => string,
  props: readonly WordProp[],
): string[] {
  return specDirs(locales).flatMap((dir) =>
    tableProblems(md, read(`${dir}/stdlib/props.md`), props).map(
      (problem) => `${dir}/stdlib/props.md: ${problem}`,
    ),
  );
}
