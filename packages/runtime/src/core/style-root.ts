let currentStyleRoot: Document | ShadowRoot | null = null;
let currentStyleHost: HTMLElement | null = null;
let currentNonce = "";

/** Point every style write at `root` (document head, or a shadow root) and theme writes at `host`. */
export function useStyleRoot(
  root: Document | ShadowRoot,
  host: HTMLElement | null,
  nonce = "",
): void {
  currentStyleRoot = root;
  currentStyleHost = host;
  currentNonce = nonce;
}

/** Where a sheet reaches `el`: the shadow root or the document that it is in. */
export function treeOf(el: Element): Document | ShadowRoot {
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root : el.ownerDocument;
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

/** A style node that the page's Content-Security-Policy lets in by the nonce the mount is given. */
export function styleNode(id: string, css: string): HTMLStyleElement {
  const style = document.createElement("style");
  style.id = id;
  if (currentNonce) style.nonce = currentNonce;
  style.textContent = css;
  return style;
}

/** Adds `css` under the active root as the style node `id`, unless it is there already. */
export function ensureStyleNode(id: string, css: string): void {
  if (!findStyleNode(id)) appendStyleNode(styleNode(id, css));
}

/** The element that carries body-level theme styles (background/fg/font). */
export function styleHostEl(): HTMLElement {
  return currentStyleHost ?? document.body;
}
