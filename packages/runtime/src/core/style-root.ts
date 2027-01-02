import { getRenderingApp, ROOT_ATTR } from "./rendering.ts";
import type { AppShape, CoreMountOptions, MountedApp } from "./types.ts";

/** What a sheet reaches the whole of, and nothing outside. */
export type Tree = Document | ShadowRoot;

type StyleOptions = Pick<CoreMountOptions, "styleHost" | "nonce" | "adoptStyles" | "styleElements">;

/** A sheet with the name it goes by, which a runtime of another version reads too. */
export type AdoptedSheet = CSSStyleSheet & { id?: string };

/** What an app has in a tree, by the names of its sheets. */
export type TreeSheets = Map<string, HTMLStyleElement | AdoptedSheet>;

/** How a tree has the sheets of an app: in elements of its own, or adopted by it. */
export type SheetsImpl = {
  /**
   * Has `css` as the whole of the sheet `id` of an app in `tree`, ahead of all others there if it
   * is `first`.
   */
  put: (tree: Tree, id: string, css: string, first: boolean, styles: AppStyles) => void;
  /** Takes what `styles` has in `tree` out of it, but for what another app has there too. */
  drop: (tree: Tree, styles: AppStyles) => void;
  /** Whether an app has the sheet `id` in `tree`. */
  has: (tree: Tree, id: string) => boolean;
};

/** Where a mounted app has its styles. */
export type AppStyles = {
  /** Tells the app from every other one on the page, those of another copy of the runtime too. */
  readonly key: string;
  /** The element that has the background and the font of the app, unless each it is drawn in does. */
  readonly host: HTMLElement | undefined;
  /** The page is the app's to style. */
  readonly hasPage: boolean;
  /** What the page's Content-Security-Policy lets its `<style>`s in by. */
  readonly nonce: string | undefined;
  readonly kept: SheetsImpl;
  /** Its sheets, by their names, each with what `put` takes of it. */
  readonly sheets: Map<string, readonly [css: string, first: boolean]>;
  /** The trees that it is drawn in. */
  readonly trees: Map<Tree, TreeSheets>;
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
  { styleHost, nonce, adoptStyles, styleElements }: StyleOptions,
): AppStyles {
  counter.__kumikiApps__ = (counter.__kumikiApps__ ?? 0) + 1;
  const key = `k${counter.__kumikiApps__}`;
  // The app that the target shows until now is on its way out.
  const others = pageKeys().filter((other) => other !== target.getAttribute(ROOT_ATTR));
  const host = styleHost ?? (hasPage && others.length === 0 ? document.body : undefined);
  if (host === document.body) setPageKeys([...others, key]);
  const styles: AppStyles = {
    key,
    host,
    hasPage,
    nonce,
    kept: (!adoptStyles && styleElements) || adopted,
    sheets: new Map(),
    trees: new Map(),
  };
  enterTree(styles, styleRoot);
  return styles;
}

export function closeStyles(styles: AppStyles): void {
  for (const tree of [...styles.trees.keys()]) leaveTree(styles, tree);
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

/** No Content-Security-Policy refuses these, and they rank after every sheet of the page. */
const adopted: SheetsImpl = {
  put(tree, id, css, first, { trees }) {
    const own = trees.get(tree);
    let sheet = own?.get(id) as AdoptedSheet | undefined;
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.id = id;
      own?.set(id, sheet);
      const others = tree.adoptedStyleSheets;
      tree.adoptedStyleSheets = first ? [sheet, ...others] : [...others, sheet];
    }
    sheet.replaceSync(css);
  },
  drop(tree, { trees }) {
    const own = trees.get(tree);
    tree.adoptedStyleSheets = tree.adoptedStyleSheets.filter(
      (sheet: AdoptedSheet) => own?.get(sheet.id ?? "") !== sheet,
    );
  },
  has: (tree, id) => tree.adoptedStyleSheets.some((sheet: AdoptedSheet) => sheet.id === id),
};

/** Has the styles of the app in `tree` too, those it has by now and those to come. */
export function enterTree(styles: AppStyles, tree: Tree): void {
  if (styles.trees.has(tree)) return;
  styles.trees.set(tree, new Map());
  for (const [id, sheet] of styles.sheets) styles.kept.put(tree, id, ...sheet, styles);
}

/** Takes the styles of the app out of `tree`, but for those another app has there too. */
export function leaveTree(styles: AppStyles, tree: Tree): void {
  styles.kept.drop(tree, styles);
  styles.trees.delete(tree);
}

/** Has the sheet `id`, which is the same for every app, in every tree of the app that is drawn. */
export function ensureSheet(
  id: string,
  css: string,
  styles: AppStyles | undefined = stylesOf(getRenderingApp()),
  first = false,
): void {
  if (styles) writeSheet(id, css, styles, first);
}

/** Writes `css` as the whole of the sheet `id` of the app, in every tree of it. */
export function writeSheet(id: string, css: string, styles: AppStyles, first = false): void {
  if (styles.sheets.get(id)?.[0] === css) return;
  styles.sheets.set(id, [css, first]);
  for (const tree of styles.trees.keys()) styles.kept.put(tree, id, css, first, styles);
}
