import { type AppStyles, ensureStyleNode } from "./style-root.ts";

/**
 * In the cascade layer that comes before every other one, so that any rule of the page wins over
 * one of these, whatever its selector and wherever it stands.
 */
export const asDefaults = (css: string): string => `@layer kumiki {${css}}`;

/**
 * How a tile looks where neither the theme, nor the page, nor a prop says. A tile that few apps
 * have brings its own. What a theme says too is in `:where`, because it may come after the theme's.
 */
export const BASE_CSS: string = asDefaults(`
[data-kumiki-tile] { box-sizing: border-box }
[data-kumiki-tile="page"] { padding: 24px }
[data-kumiki-tile="page"] [data-kumiki-tile="page"] { padding: 0 }
:where([data-kumiki-tile="heading"]) { margin: 0 0 12px }
:is(button, input, textarea, select)[data-kumiki-tile] { font: inherit }
button[data-kumiki-tile] { padding: 6px 12px; cursor: pointer }
[data-kumiki-tile="card"] { margin-bottom: 12px; padding: 16px; border-radius: 8px }
[data-kumiki-tile="divider"] { align-self: stretch; margin: 8px 0; border: 0 solid; border-top-width: 1px }
:where([data-kumiki-tile="divider"]) { color: #ddd }
[data-kumiki-tile="divider"][aria-orientation="vertical"] { margin: 0; border-width: 0 0 0 1px }
`);

/** What a page's body can hold beside an app that is all the page shows. */
const BESIDE =
  "base, script, style, link, template, noscript, div:empty, [data-kumiki-toast-stack]";

/** What the body that `where` matches has where the page says nothing. */
const pageCss = (where = ""): string =>
  asDefaults(`body${where} { margin: 0; font-family: system-ui, sans-serif }`);

/** The page's rules for markup that no script has mounted yet, where `fillsPage` would hold. */
export const servedPageCss = (): string =>
  pageCss(`:has(> * > [data-kumiki-tile]):not(:has(> :not(${BESIDE}) ~ :not(${BESIDE})))`);

/** Whether the page is the one app's that is drawn in `target`, and no host's that shows more. */
const fillsPage = (target: Element): boolean =>
  (target === document.body || target.parentNode === document.body) &&
  [...document.body.children].every((el) => el === target || el.matches(BESIDE));

/**
 * Puts the defaults in, ahead of the page's own sheets: a layer ranks by where it is first named.
 * A page that an app is only a part of keeps the margin and the font it has. One that the runtime
 * gave them to has them until the last of its apps is gone.
 */
export function ensureBaseSheet(styles: AppStyles, target: Element): void {
  const id = "kumiki-page";
  if (styles.root === document && (document.getElementById(id) || fillsPage(target))) {
    ensureStyleNode(id, pageCss(), styles, true);
  }
  ensureStyleNode("kumiki-base", BASE_CSS, styles, true);
}
