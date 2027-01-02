import type { OtherNames } from "@kumikijs/compiler";
import type { MarkdownRenderer } from "vitepress";
import { codeSpans, markedTableRows, specDirs } from "./spec-index";

const START = "<!-- names:start -->";
const END = "<!-- names:end -->";

const shown = ({ written, here }: OtherNames) => `${written.join(" ")} → ${here.join(" ")}`;

function tableProblems(md: MarkdownRenderer, page: string, names: readonly OtherNames[]): string[] {
  const table = markedTableRows(md.parse(page, {}), START, END);
  if (!table) return [`no table of names between ${START} and ${END}`];
  const rows = table.map(([written, here]) =>
    shown({ written: codeSpans(written), here: codeSpans(here) }),
  );
  const answered = names.map(shown);
  return [
    ...answered
      .filter((a) => !rows.includes(a))
      .map((a) => `the checker answers ${a}, and it has no row`),
    ...rows
      .filter((r) => !answered.includes(r))
      .map((r) => `${r} has a row, and the checker does not answer it`),
    ...rows.filter((r, i) => rows.indexOf(r) < i).map((r) => `${r} has two rows`),
  ];
}

/** Each locale's `tools/fix.md` lists, in its table of names, what the checker answers by another name. */
export function nameTableProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  read: (page: string) => string,
  names: readonly OtherNames[],
): string[] {
  return specDirs(locales).flatMap((dir) =>
    tableProblems(md, read(`${dir}/tools/fix.md`), names).map(
      (problem) => `${dir}/tools/fix.md: ${problem}`,
    ),
  );
}
