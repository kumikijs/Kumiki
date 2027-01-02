import { type AppStyles, ensureStyleNode } from "./style-root.ts";

/**
 * In the cascade layer that comes before every other one, so that any rule of the page wins over
 * one of these, whatever its selector and wherever it stands.
 */
export const asDefaults = (css: string): string => `@layer kumiki {${css}}`;

/**
 * How a tile looks where neither the theme, nor the page, nor a prop says. A tile that few apps
 * have brings its own. What a theme says too is in `:where`, because it may come after the theme's.
 * A word breaks where it is wider than its tile. What stands side by side is no narrower than its
 * words for it, or the words of a menu would break where there is not enough room for all of it.
 * Each tile has that of the one around it, so that a box can say it for all that is in it.
 */
export const BASE_CSS: string = asDefaults(`
[data-kumiki-tile] { box-sizing: border-box }
:where([data-kumiki-tile]:not([data-kumiki-tile] *)) { overflow-wrap: anywhere }
:is([data-kumiki-tile="row"], [data-kumiki-tile="grid"], [data-kumiki-tile="table"]) { overflow-wrap: break-word }
[data-kumiki-placed] { display: flex; flex-direction: column }
[data-kumiki-tile="grid"] > :is(input, textarea, select) { max-width: 100% }
[data-kumiki-tile="page"] { padding: 24px }
[data-kumiki-tile="page"] [data-kumiki-tile="page"] { padding: 0 }
:where([data-kumiki-tile="heading"]) { margin: 0 0 12px }
:is(button, input, textarea, select)[data-kumiki-tile] { font: inherit }
button[data-kumiki-tile] { padding: 6px 12px; cursor: pointer }
:where(button[data-kumiki-tile]:enabled) { color: var(--kumiki-on-bg, ButtonText) }
:is(button, input, textarea, select)[data-kumiki-tile]:disabled { cursor: not-allowed }
:is([data-kumiki-tile="card"], [data-kumiki-tile="panel"]) { padding: 16px; border-width: 1px; border-style: solid; border-radius: 8px }
:where([data-kumiki-tile="card"], [data-kumiki-tile="panel"]) { border-color: #ddd }
[data-kumiki-tile="card"] { margin-bottom: 12px; box-shadow: 0 1px 2px rgba(0,0,0,0.08) }
[data-kumiki-tile="divider"] { flex-shrink: 9999; width: 100%; margin: 8px 0; border: 0 solid; border-top-width: 1px }
:where([data-kumiki-tile="divider"]) { color: #ddd }
[data-kumiki-tile="row"] > [data-kumiki-tile="divider"] { align-self: center }
[data-kumiki-tile="divider"][aria-orientation="vertical"] { flex-shrink: 0; align-self: stretch; width: 1px; margin: 0 }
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

/**
 * Whether the page is the one app's that is drawn in `target`, and no host's that shows more. What
 * was served in the target gives way to the app.
 */
function fillsPage(target: Element, served: boolean): boolean {
  const { body } = document;
  if (target === body && served) return true;
  if (!body || (target !== body && target.parentNode !== body)) return false;
  return [...body.childNodes].every((node) =>
    node instanceof Element
      ? node === target || node.matches(BESIDE)
      : !(node instanceof Text) || node.data.trim() === "",
  );
}

/**
 * Puts the defaults in, ahead of the page's own sheets: a layer ranks by where it is first named.
 * A page that an app is only a part of keeps the margin and the font it has. One that the runtime
 * gave them to has them until the last of its apps is gone.
 */
export function ensureBaseSheet(styles: AppStyles, target: Element, served: boolean): void {
  const takePage = (): void => {
    const id = "kumiki-page";
    if (!styles.hasPage || !styles.trees.has(document)) return;
    if (document.getElementById(id) || fillsPage(target, served)) {
      ensureStyleNode(id, pageCss(), styles, true);
    }
  };
  // Until the page is read to its end, what it shows beside the app may be still to come.
  if (document.readyState !== "loading") takePage();
  else document.addEventListener("DOMContentLoaded", takePage, { once: true });
  ensureStyleNode("kumiki-base", BASE_CSS, styles, true);
}
