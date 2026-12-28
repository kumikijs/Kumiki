import { findStyleNode, styleRoot } from "./style-root.ts";

/**
 * In the cascade layer that comes before every other one, so that any rule of the page wins over
 * one of these, whatever its selector and wherever it stands.
 */
export const asDefaults = (css: string): string => `@layer kumiki {${css}}`;

/**
 * How a tile looks where neither the theme, nor the page, nor a prop says. A tile that few apps
 * have brings its own, in `:where` because it may come after the theme's.
 */
export const BASE_CSS: string = asDefaults(`
[data-kumiki-tile] { box-sizing: border-box }
[data-kumiki-tile="card"] { margin-bottom: 12px; padding: 16px; border-radius: 8px }
[data-kumiki-tile="divider"] { align-self: stretch; margin: 8px 0; border: 0 solid; border-top-width: 1px; color: #ddd }
[data-kumiki-tile="divider"][aria-orientation="vertical"] { margin: 0; border-width: 0 0 0 1px }
`);

/** Puts the defaults in, ahead of the page's own sheets: a layer ranks by where it is first named. */
export function ensureBaseSheet(): void {
  if (findStyleNode("kumiki-base")) return;
  const sheet = document.createElement("style");
  sheet.id = "kumiki-base";
  sheet.textContent = BASE_CSS;
  styleRoot().prepend(sheet);
}
