import type { MarkdownRenderer } from "vitepress";
import { codeSpans, markedTableRows, specDirs } from "./spec-index";

const START = "<!-- capabilities:start -->";
const END = "<!-- capabilities:end -->";

/** Each locale's table of standard capabilities names each that the compiler accepts, once. */
export function capabilityTableProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  read: (page: string) => string,
  standard: ReadonlySet<string>,
): string[] {
  return specDirs(locales).flatMap((dir) => {
    const page = `${dir}/stdlib/capabilities.md`;
    const table = markedTableRows(md.parse(read(page), {}), START, END);
    if (!table) return [`${page}: no table between ${START} and ${END}`];
    const listed = table.flatMap(([cell]) => codeSpans(cell));
    const twice = listed.filter((cap, i) => listed.indexOf(cap) !== i);
    return [
      ...[...standard].filter((c) => !listed.includes(c)).map((c) => `${page}: ${c} has no row`),
      ...listed.filter((c) => !standard.has(c)).map((c) => `${page}: ${c} is no capability`),
      ...twice.map((c) => `${page}: ${c} is listed twice`),
    ];
  });
}
