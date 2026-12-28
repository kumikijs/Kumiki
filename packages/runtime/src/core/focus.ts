import { LEAVING } from "./seats.ts";

/** The element with the focus in the document or shadow root that holds `node`. */
export function activeIn(node: Node): Element | null {
  const root = node.getRootNode();
  return "activeElement" in root ? (root as Document | ShadowRoot).activeElement : null;
}

/** The elements in `parent` but for those of tiles on their way out, and a style served with them. */
const standingIn = (parent: Element): Element[] =>
  [...parent.children].filter((child) => !child.hasAttribute(LEAVING) && child.tagName !== "STYLE");

export function domPath(el: Element, root: Element): number[] {
  const path: number[] = [];
  let cur: Element | null = el;
  while (cur && cur !== root) {
    const parent: Element | null = cur.parentElement;
    if (!parent) break;
    path.unshift(standingIn(parent).indexOf(cur));
    cur = parent;
  }
  return path;
}

export function elementAtPath(path: readonly number[], root: Element): Element | null {
  let cur: Element | null = root;
  for (const idx of path) {
    if (!cur) return null;
    cur = standingIn(cur)[idx] ?? null;
  }
  return cur;
}
