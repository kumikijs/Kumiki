import type { MarkdownRenderer } from "vitepress";
import { markedTableRows, type Token } from "./spec-index";

const START = "<!-- apps:start -->";
const END = "<!-- apps:end -->";
const APP = /^\.\/apps\/([^/]+)\/$/;

/** The app a row's App cell links to, when the link's text names it too. */
function linked(cell: Token): string | undefined {
  const [open, text, close, ...rest] = cell.children ?? [];
  if (open?.type !== "link_open" || close?.type !== "link_close" || rest.length > 0)
    return undefined;
  const app = APP.exec(open.attrGet("href") ?? "")?.[1];
  return app !== undefined && app === text?.content ? app : undefined;
}

/**
 * What keeps a README's apps table from listing each app once, under a link to its directory.
 * `page` names the README in each problem, and `apps` are the names of the app directories.
 */
export function appTableProblems(
  md: MarkdownRenderer,
  page: string,
  readme: string,
  apps: readonly string[],
): string[] {
  const table = markedTableRows(md.parse(readme, {}), START, END);
  if (!table) return [`${page}: no apps table between ${START} and ${END}`];
  const problems: string[] = [];
  const rows = new Map<string, number>();
  for (const [cell] of table) {
    const app = linked(cell);
    if (app) rows.set(app, (rows.get(app) ?? 0) + 1);
    else problems.push(`a row of the apps table links to no app: ${cell.content}`);
  }
  for (const [app, count] of rows) if (count > 1) problems.push(`${app} has ${count} rows`);
  for (const app of apps) if (!rows.has(app)) problems.push(`${app} is an app and has no row`);
  for (const app of rows.keys()) {
    if (!apps.includes(app)) problems.push(`${app} has a row and is no app`);
  }
  return problems.map((problem) => `${page}: ${problem}`);
}
