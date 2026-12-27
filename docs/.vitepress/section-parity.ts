import type { MarkdownRenderer } from "vitepress";
import { specDirs } from "./spec-index";

/** A section's number has a dot, so a heading that opens with a count (`3 ways to …`) is none. */
const SECTION = /^\d+(?:\.\d+)+(?=\s)/;

type Section = { number: string; level: string };

/** The numbered sections of a page, in order, each with its heading's tag. */
function sections(md: MarkdownRenderer, source: string): Section[] {
  const tokens = md.parse(source, {});
  return tokens.flatMap((token, i) => {
    const number =
      token.type === "heading_open" ? SECTION.exec(tokens[i + 1]?.content ?? "")?.[0] : undefined;
    return number === undefined ? [] : [{ number, level: token.tag }];
  });
}

/** What keeps two tracks of one page from having the same sections at the same levels in one order. */
function pageProblems(from: string, a: Section[], to: string, b: Section[]): string[] {
  const levels = (of: Section[]) => new Map(of.map((s) => [s.number, s.level]));
  const [inA, inB] = [levels(a), levels(b)];
  const lacks = (page: string, there: Map<string, string>, other: string, of: Section[]) => {
    const missing = of.filter((s) => !there.has(s.number)).map((s) => s.number);
    return missing.length > 0 ? [`${page} lacks ${missing.join(", ")}, which ${other} has`] : [];
  };
  const problems = [...lacks(to, inB, from, a), ...lacks(from, inA, to, b)];
  for (const [number, level] of inA) {
    const other = inB.get(number);
    if (other !== undefined && other !== level) {
      problems.push(`${number} is an ${level} in ${from} and an ${other} in ${to}`);
    }
  }
  const order = (of: Section[], shared: Map<string, string>) =>
    of.filter((s) => shared.has(s.number)).map((s) => s.number);
  const [orderA, orderB] = [order(a, inB), order(b, inA)];
  const at = [...orderA, undefined].findIndex((number, i) => number !== orderB[i]);
  if (at >= 0) {
    const [hasA, hasB] = [orderA[at] ?? "no more", orderB[at] ?? "no more"];
    problems.push(`${to} has ${hasB} where ${from} has ${hasA}`);
  }
  return problems;
}

/**
 * Every locale's spec has the pages the root locale's has, and each page the same numbered
 * sections, at the same heading levels and in the same order. `pages` are the site's pages, and
 * `read` answers a page's source by its path under the site.
 */
export function sectionParityProblems(
  md: MarkdownRenderer,
  locales: Readonly<Record<string, unknown>>,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  const [root = "spec", ...others] = specDirs(locales);
  const names = (dir: string) =>
    pages.filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1));
  return others.flatMap((dir) => {
    const [there, here] = [names(root), names(dir)];
    return [...new Set([...there, ...here])].flatMap((name) => {
      const [from, to] = [`${root}/${name}`, `${dir}/${name}`];
      if (!here.includes(name)) return [`${to} does not exist, and ${from} does`];
      if (!there.includes(name)) return [`${from} does not exist, and ${to} does`];
      return pageProblems(from, sections(md, read(from)), to, sections(md, read(to)));
    });
  });
}
