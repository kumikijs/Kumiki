import type { DeclaredVerb } from "@kumikijs/cli";
import type { MarkdownRenderer } from "vitepress";
import { codeSpans, markedTableRows, specDirs, type Token } from "./spec-index";

const START = "<!-- verbs:start -->";
const END = "<!-- verbs:end -->";

type Synopsis = Omit<DeclaredVerb, "name">;

const shown = (words: readonly string[]) => (words.length > 0 ? words.join(" ") : "none");

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((word) => b.includes(word));

/** `<file> [layer]` in one span, or `—` for none. */
const declaredArgs = (cell: Token | undefined): string[] =>
  codeSpans(cell).flatMap((span) => span.split(" "));

function tableProblems(md: MarkdownRenderer, page: string, verbs: DeclaredVerb[]): string[] {
  const table = markedTableRows(md.parse(page, {}), START, END);
  if (!table) return [`no verb table between ${START} and ${END}`];
  const problems: string[] = [];
  const rows = new Map<string, Synopsis>();
  for (const [verbCell, argsCell, optionsCell] of table) {
    const name = codeSpans(verbCell)[0];
    if (name === undefined) problems.push(`a row names no verb: ${verbCell.content}`);
    else if (rows.has(name)) problems.push(`${name} has two rows`);
    else rows.set(name, { args: declaredArgs(argsCell), options: codeSpans(optionsCell) });
  }
  for (const { name, args, options } of verbs) {
    const row = rows.get(name);
    if (row === undefined) {
      problems.push(`the CLI has ${name}, which has no row`);
      continue;
    }
    rows.delete(name);
    if (shown(row.args) !== shown(args)) {
      problems.push(
        `${name}'s row gives the arguments ${shown(row.args)}, and the verb takes ${shown(args)}`,
      );
    }
    if (!sameSet(row.options, options)) {
      problems.push(
        `${name}'s row gives the options ${shown(row.options)}, and the verb takes ${shown(options)}`,
      );
    }
  }
  for (const name of rows.keys()) problems.push(`${name} has a row and is no verb of the CLI`);
  return problems;
}

/**
 * Each locale's `tools/cli.md` lists, in its verb table, one row per verb of the CLI, with its
 * arguments in order and all of its options.
 */
export function verbTableProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  read: (page: string) => string,
  verbs: DeclaredVerb[],
): string[] {
  return specDirs(locales).flatMap((dir) =>
    tableProblems(md, read(`${dir}/tools/cli.md`), verbs).map(
      (problem) => `${dir}/tools/cli.md: ${problem}`,
    ),
  );
}
