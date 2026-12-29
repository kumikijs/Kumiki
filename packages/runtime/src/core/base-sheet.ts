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
[data-kumiki-tile="card"] { margin-bottom: 12px; padding: 16px; border-radius: 8px }
[data-kumiki-tile="divider"] { flex-shrink: 9999; width: 100%; margin: 8px 0; border: 0 solid; border-top-width: 1px }
:where([data-kumiki-tile="divider"]) { color: #ddd }
[data-kumiki-tile="row"] > [data-kumiki-tile="divider"] { align-self: center }
[data-kumiki-tile="divider"][aria-orientation="vertical"] { flex-shrink: 0; align-self: stretch; width: 1px; margin: 0 }
`);

/** Puts the defaults in, ahead of the page's own sheets: a layer ranks by where it is first named. */
export function ensureBaseSheet(styles: AppStyles): void {
  ensureStyleNode("kumiki-base", BASE_CSS, styles, true);
}
