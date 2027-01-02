/** The path a page is served at. */
const pathOf = (page: string): string =>
  `/${page.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "")}`;

/** Each rule of a `_redirects` file that leads to no page, or takes the path of one. */
export function redirectProblems(rules: string, pages: readonly string[]): string[] {
  const paths = new Set(pages.map(pathOf));
  return rules.split("\n").flatMap((rule, i) => {
    const [from, to] = rule.trim().split(/\s+/);
    if (!from || !to || from.startsWith("#")) return [];
    return [
      ...(paths.has(to.replace(/#.*/, "")) ? [] : [`line ${i + 1}: ${to} is no page`]),
      ...(paths.has(from) ? [`line ${i + 1}: ${from} is a page, which nobody would reach`] : []),
    ];
  });
}
