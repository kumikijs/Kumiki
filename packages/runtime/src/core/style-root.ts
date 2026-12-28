let currentStyleRoot: Document | ShadowRoot | null = null;
let currentStyleHost: HTMLElement | null = null;

/** Point every style write at `root` (document head, or a shadow root) and theme writes at `host`. */
export function useStyleRoot(root: Document | ShadowRoot, host: HTMLElement | null): void {
  currentStyleRoot = root;
  currentStyleHost = host;
}

export function findStyleNode(id: string): HTMLStyleElement | null {
  const root = currentStyleRoot ?? document;
  return root.getElementById(id) as HTMLStyleElement | null;
}

/** Where the style nodes of the active root stand. */
export function styleRoot(): ParentNode & Node {
  const root = currentStyleRoot ?? document;
  return (root as Document).head ?? root;
}

export function appendStyleNode(style: HTMLStyleElement): void {
  styleRoot().appendChild(style);
}

/** Adds `css` under the active root as the style node `id`, unless it is there already. */
export function ensureStyleNode(id: string, css: string): void {
  if (findStyleNode(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.appendChild(document.createTextNode(css));
  appendStyleNode(style);
}

/** The element that carries body-level theme styles (background/fg/font). */
export function styleHostEl(): HTMLElement {
  return currentStyleHost ?? document.body;
}
