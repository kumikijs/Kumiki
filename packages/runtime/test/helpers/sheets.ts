type Tree = Document | ShadowRoot;

/** What each adopted sheet was given: happy-dom reads no `@layer` of it back. */
const given = new WeakMap<CSSStyleSheet, string>();
const { replaceSync } = CSSStyleSheet.prototype;
CSSStyleSheet.prototype.replaceSync = function (css: string): void {
  given.set(this, css);
  replaceSync.call(this, css);
};

export type NamedSheet = { readonly id: string; readonly css: string };

/** The sheets in `tree`, in the order they rank in: its `<style>`s, and those it has adopted. */
export const sheetsIn = (tree: Tree): NamedSheet[] => [
  ...[...tree.querySelectorAll("style")].map(({ id, textContent }) => ({ id, css: textContent })),
  ...tree.adoptedStyleSheets.map((sheet: CSSStyleSheet & { id?: string }) => ({
    id: sheet.id ?? "",
    css: given.get(sheet) ?? "",
  })),
];

export const sheetNames = (tree: Tree): string[] => sheetsIn(tree).map(({ id }) => id);

/** What the sheet `kind` of the app that is mounted in `target` says, for its rules alone. */
export function ownSheet(
  target: HTMLElement,
  kind: "theme" | "motions" | "states",
): string | undefined {
  const name = `kumiki-${kind}-${target.dataset.kumikiRoot}`;
  const tree = target.getRootNode() as Tree;
  return sheetsIn(tree).find(({ id }) => id === name)?.css;
}
