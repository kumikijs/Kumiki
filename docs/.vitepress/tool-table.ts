import type { MarkdownRenderer } from "vitepress";
import { codeSpans, markedTableRows, specDirs } from "./spec-index";

const START = "<!-- tools:start -->";
const END = "<!-- tools:end -->";

/** A tool the MCP server registers. An argument the call may leave out ends in `?`. */
export type RegisteredTool = { name: string; args: string[] };

/** The arguments an Arguments cell declares, as `name: type, optional?: type`, or `—` for none. */
const declaredArgs = (cell: string | undefined): string[] =>
  cell === undefined ? [] : cell.split(",").map((arg) => arg.split(":")[0]?.trim() ?? "");

const shown = (args: string[]) => (args.length > 0 ? `(${args.join(", ")})` : "no arguments");

const sameArgs = (a: string[], b: string[]) =>
  a.length === b.length && a.every((arg) => b.includes(arg)) && b.every((arg) => a.includes(arg));

function tableProblems(md: MarkdownRenderer, page: string, tools: RegisteredTool[]): string[] {
  const table = markedTableRows(md.parse(page, {}), START, END);
  if (!table) return [`no tool table between ${START} and ${END}`];
  const problems: string[] = [];
  const rows = new Map<string, string[]>();
  for (const [toolCell, argsCell] of table) {
    const name = codeSpans(toolCell)[0];
    if (name === undefined) problems.push(`a row names no tool: ${toolCell.content}`);
    else if (rows.has(name)) problems.push(`${name} has two rows`);
    else rows.set(name, declaredArgs(codeSpans(argsCell)[0]));
  }
  for (const { name, args } of tools) {
    const declared = rows.get(name);
    if (!declared) problems.push(`${name} is registered and has no row`);
    else if (!sameArgs(declared, args)) {
      problems.push(`${name}'s row gives ${shown(declared)}, and the tool takes ${shown(args)}`);
    }
    rows.delete(name);
  }
  for (const name of rows.keys()) problems.push(`${name} has a row and is not registered`);
  return problems;
}

/**
 * Each locale's `tools/mcp.md` lists, in its tool table, one row per registered tool, naming every
 * argument the tool takes and marking with `?` the ones a call may leave out.
 */
export function toolTableProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  read: (page: string) => string,
  tools: RegisteredTool[],
): string[] {
  return specDirs(locales).flatMap((dir) =>
    tableProblems(md, read(`${dir}/tools/mcp.md`), tools).map(
      (problem) => `${dir}/tools/mcp.md: ${problem}`,
    ),
  );
}

/** The package README groups related tools in one row, so it is held to the names alone. */
export function toolListProblems(
  md: MarkdownRenderer,
  readme: string,
  tools: RegisteredTool[],
): string[] {
  const table = markedTableRows(md.parse(readme, {}), START, END);
  if (!table) return [`no tool table between ${START} and ${END}`];
  const listed = table.flatMap(([cell]) => codeSpans(cell));
  const registered = tools.map((t) => t.name);
  return [
    ...registered
      .filter((n) => !listed.includes(n))
      .map((n) => `${n} is registered and has no row`),
    ...listed
      .filter((n) => !registered.includes(n))
      .map((n) => `${n} has a row and is not registered`),
  ];
}
