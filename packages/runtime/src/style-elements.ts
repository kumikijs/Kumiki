import type { AppStyles, SheetsImpl, Tree } from "./core.ts";

/** The `<style>` with `id` in `tree`, which the apps whose `css` it is share, and their keys on it. */
function shareElement(
  tree: Tree,
  id: string,
  css: string,
  first: boolean,
  styles: AppStyles,
): void {
  let node = tree.getElementById(id) as HTMLStyleElement | null;
  // A runtime of another version has other rules by this name.
  if (node && node.textContent !== css) {
    shareElement(tree, `${id}-more`, css, first, styles);
    return;
  }
  // One without a class is of a runtime that does not count users, so it is not this one's to take.
  const counted = node === null || node.classList.length > 0;
  if (!node) {
    node = document.createElement("style");
    node.id = id;
    if (styles.nonce) node.nonce = styles.nonce;
    node.textContent = css;
    const parent = (tree as Document).head ?? tree;
    if (first) parent.prepend(node);
    else parent.append(node);
  }
  if (counted) {
    node.classList.add(styles.key);
    styles.trees.get(tree)?.set(id, node);
  }
}

/**
 * Has the styles of an app in `<style>` elements, which can stand ahead of the sheets of the page:
 * what the app says in a layer is then under every layer of the page.
 */
export const styleElements: SheetsImpl = {
  put(tree, id, css, first, styles) {
    const own = styles.trees.get(tree)?.get(id) as HTMLStyleElement | undefined;
    if (own) own.textContent = css;
    else shareElement(tree, id, css, first, styles);
  },
  drop(tree, { key, trees }) {
    for (const node of (trees.get(tree)?.values() ?? []) as Iterable<HTMLStyleElement>) {
      node.classList.remove(key);
      if (node.classList.length === 0) node.remove();
    }
  },
  has: (tree, id) => tree.getElementById(id) !== null,
};
