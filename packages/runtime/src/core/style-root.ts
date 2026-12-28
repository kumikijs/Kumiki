import { getRenderingApp } from "./rendering.ts";
import type { AppShape, MountedApp } from "./types.ts";

/** Where a mounted app has its styles. */
export type AppStyles = {
  /** Tells the app from every other one on the page, those of another copy of the runtime too. */
  readonly key: string;
  readonly root: Document | ShadowRoot;
  /** The element that has the background and the font of the app, unless each it is drawn in does. */
  readonly host: HTMLElement | undefined;
  /** The style nodes that it uses. */
  readonly nodes: Set<HTMLStyleElement>;
  /** What its theme styles: `host`, or each element it is drawn in. */
  hosts?: Set<HTMLElement>;
  /** The name of the theme it was last styled by. */
  theme?: string | undefined;
};

const page = globalThis as { __kumikiApps__?: number };

export function openStyles(
  root: Document | ShadowRoot = document,
  host: HTMLElement | undefined = undefined,
): AppStyles {
  page.__kumikiApps__ = (page.__kumikiApps__ ?? 0) + 1;
  return { key: `k${page.__kumikiApps__}`, root, host, nodes: new Set() };
}

export const stylesOf = (app: AppShape | undefined): AppStyles | undefined =>
  (app as MountedApp | undefined)?._styles;

/** Matches what the app `key` draws, and nothing of an app that is mounted somewhere inside it. */
export const drawnBy = (key: string): string => {
  const root = `[data-kumiki-root="${key}"]`;
  return `:where(${root} :not(${root} [data-kumiki-root]:not(${root}) *))`;
};

/**
 * The style node `id`, of all the apps under its root that use it, with `css` in it from the first
 * of them on.
 */
export function ensureStyleNode(
  id: string,
  css: string,
  styles: AppStyles | undefined = stylesOf(getRenderingApp()),
  first = false,
): HTMLStyleElement {
  const root = styles?.root ?? document;
  let node = root.getElementById(id) as HTMLStyleElement | null;
  if (!node) {
    node = document.createElement("style");
    node.id = id;
    node.textContent = css;
    const parent = (root as Document).head ?? root;
    if (first) parent.prepend(node);
    else parent.append(node);
  }
  if (styles) {
    // Each of them is a class of the node, which another copy of the runtime reads as well.
    node.classList.add(styles.key);
    styles.nodes.add(node);
  }
  return node;
}

/** Takes the app from the style nodes it uses, and away with those no other one does. */
export function dropStyles({ key, nodes }: AppStyles): void {
  for (const node of nodes) {
    node.classList.remove(key);
    if (node.classList.length === 0) node.remove();
  }
  nodes.clear();
}
