import { getRenderingApp, ROOT_ATTR } from "./rendering.ts";
import type { AppShape, MountedApp, MountOptions } from "./types.ts";

/** What a sheet reaches the whole of, and nothing outside. */
export type Tree = Document | ShadowRoot;

type StyleOptions = Pick<MountOptions, "styleHost" | "nonce">;

type Sheet = { readonly css: string; readonly first: boolean };

/** Where a mounted app has its styles. */
export type AppStyles = {
  /** Tells the app from every other one on the page, those of another copy of the runtime too. */
  readonly key: string;
  /** The element that has the background and the font of the app, unless each it is drawn in does. */
  readonly host: HTMLElement | undefined;
  /** The page is the app's to style. */
  readonly hasPage: boolean;
  /** What the page's Content-Security-Policy lets its style nodes in by. */
  readonly nonce: string | undefined;
  /** What it has in each of its style nodes, by their id. */
  readonly sheets: Map<string, Sheet>;
  /** The trees that it is drawn in, and the style nodes there that count it among their users. */
  readonly trees: Map<Tree, Set<HTMLStyleElement>>;
  /** What its theme styles: `host`, or each element it is drawn in. */
  hosts?: Map<HTMLElement, { readonly inline: boolean }>;
  /** The name of the theme it was last styled by. */
  theme?: string | undefined;
};

const counter = globalThis as { __kumikiApps__?: number };

/** The keys of the apps that style the page itself, on its body for another copy of the runtime to read. */
const PAGE_ATTR = "data-kumiki-page";
const pageKeys = (): string[] =>
  document.body?.getAttribute(PAGE_ATTR)?.split(" ").filter(Boolean) ?? [];

function setPageKeys(keys: string[]): void {
  if (keys.length > 0) document.body?.setAttribute(PAGE_ATTR, keys.join(" "));
  else document.body?.removeAttribute(PAGE_ATTR);
}

/** Opens the styles of an app that is mounted in `target`, for the page itself if it `hasPage` and no other app does. */
export function openStyles(
  target: HTMLElement,
  styleRoot: Tree,
  hasPage: boolean,
  { styleHost, nonce }: StyleOptions,
): AppStyles {
  counter.__kumikiApps__ = (counter.__kumikiApps__ ?? 0) + 1;
  const key = `k${counter.__kumikiApps__}`;
  // The app that the target shows until now is on its way out.
  const others = pageKeys().filter((other) => other !== target.getAttribute(ROOT_ATTR));
  const host = styleHost ?? (hasPage && others.length === 0 ? document.body : undefined);
  if (host === document.body) setPageKeys([...others, key]);
  const styles: AppStyles = { key, host, hasPage, nonce, sheets: new Map(), trees: new Map() };
  enterTree(styles, styleRoot);
  return styles;
}

export function closeStyles(styles: AppStyles): void {
  for (const tree of [...styles.trees.keys()]) leaveTree(styles, tree);
  styles.sheets.clear();
  setPageKeys(pageKeys().filter((key) => key !== styles.key));
}

export const stylesOf = (app: AppShape | undefined): AppStyles | undefined =>
  (app as MountedApp | undefined)?._styles;

/** The shadow root or the document that `el` is in. */
export function treeOf(el: Element): Tree {
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root : el.ownerDocument;
}

/** Matches what the app `key` draws, and nothing of an app that is mounted somewhere inside it. */
export const drawnBy = (key: string): string => {
  const root = `[data-kumiki-root="${key}"]`;
  return `:where(${root} :not(${root} [data-kumiki-root]:not(${root}) *))`;
};

/** Has the styles of the app in `tree` too, those it has by now and those to come. */
export function enterTree(styles: AppStyles, tree: Tree): void {
  if (styles.trees.has(tree)) return;
  styles.trees.set(tree, new Set());
  for (const [id, sheet] of styles.sheets) putSheet(tree, id, sheet, styles);
}

/** Takes the app from the style nodes in `tree`, and away with those no other app uses. */
export function leaveTree({ key, trees }: AppStyles, tree: Tree): void {
  for (const node of trees.get(tree) ?? []) {
    node.classList.remove(key);
    if (node.classList.length === 0) node.remove();
  }
  trees.delete(tree);
}

/** The style node `id` in every tree of the app, which it shares with the other apps whose `css` it is. */
export function ensureStyleNode(
  id: string,
  css: string,
  styles: AppStyles | undefined = stylesOf(getRenderingApp()),
  first = false,
): void {
  if (!styles) putSheet(document, id, { css, first });
  else if (!styles.sheets.has(id)) writeSheet(id, css, styles, first);
}

/** Writes `css` as the whole of the style node `id`, which is the app's own, in every tree of it. */
export function writeSheet(id: string, css: string, styles: AppStyles, first = false): void {
  const written = styles.sheets.get(id);
  if (written?.css === css) return;
  const sheet = { css, first };
  styles.sheets.set(id, sheet);
  for (const tree of styles.trees.keys()) {
    const node = written && tree.getElementById(id);
    if (node) node.textContent = css;
    else putSheet(tree, id, sheet, styles);
  }
}

function putSheet(tree: Tree, id: string, sheet: Sheet, styles?: AppStyles): void {
  const { css, first } = sheet;
  let node = tree.getElementById(id) as HTMLStyleElement | null;
  // A runtime of another version has other rules by this name.
  if (node && node.textContent !== css) {
    putSheet(tree, `${id}-more`, sheet, styles);
    return;
  }
  // One without a class is of a runtime that does not count users, so it is not this one's to take.
  const counted = node === null || node.classList.length > 0;
  if (!node) {
    node = document.createElement("style");
    node.id = id;
    if (styles?.nonce) node.nonce = styles.nonce;
    node.textContent = css;
    const parent = (tree as Document).head ?? tree;
    if (first) parent.prepend(node);
    else parent.append(node);
  }
  if (styles && counted) {
    node.classList.add(styles.key);
    styles.trees.get(tree)?.add(node);
  }
}
