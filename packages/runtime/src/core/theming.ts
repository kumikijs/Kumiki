import { appendStyleNode, findStyleNode, styleHostEl } from "./style-root.ts";
import { currentThemeOf, resolvedThemeName } from "./theme.ts";
import { HOST_STYLES, themeSheet, themeText } from "./theme-sheet.ts";
import type { AppShape, Theme, ThemingImpl } from "./types.ts";

/** What each host had of its own in the properties a theme has styled since. */
const HOST_OWN = new WeakMap<HTMLElement, Map<string, string>>();

/** Styles `host` by `theme`, and by nothing an earlier theme gave it. */
function styleHost(host: HTMLElement, theme: Theme | null): void {
  const own = HOST_OWN.get(host) ?? new Map<string, string>();
  HOST_OWN.set(host, own);
  for (const [property, ...path] of HOST_STYLES) {
    const had = own.get(property);
    if (had !== undefined) host.style.setProperty(property, had);
    const value = themeText(theme, ...path);
    if (value === undefined) continue;
    if (had === undefined) own.set(property, ownValue(host, property));
    host.style.setProperty(property, value);
  }
}

// `background` reads as nothing where the host has a `background-color` and no more.
const ownValue = ({ style }: HTMLElement, property: string): string =>
  style.getPropertyValue(property) || style.getPropertyValue(`${property}-color`);

/** The name of the theme each app was last styled by. */
const applied = new WeakMap<AppShape, string | undefined>();

function applyInitialTheme(app: AppShape): void {
  applied.set(app, resolvedThemeName(app));
  applyThemeDefaults(app);
}

function maybeReapplyTheme(app: AppShape): void {
  if (resolvedThemeName(app) !== applied.get(app)) applyInitialTheme(app);
}

function applyThemeDefaults(app: AppShape): void {
  const selected = resolvedThemeName(app);
  if (selected && app.themes && !(selected in app.themes)) {
    console.warn(
      `Theme "${selected}" is not declared; rendering with the built-in defaults. ` +
        `Declared themes: ${Object.keys(app.themes).join(", ") || "(none)"}`,
    );
  }
  const theme = currentThemeOf(app);
  styleHost(styleHostEl(), theme);
  findStyleNode("kumiki-theme-base")?.remove();
  if (!theme) return;
  const css = document.createElement("style");
  css.id = "kumiki-theme-base";
  css.textContent = themeSheet(theme);
  appendStyleNode(css);
}

/** What an app that declares a theme paints from it outside its tiles: the page, and each tile's base look. */
export const theming: ThemingImpl = {
  applyInitial: applyInitialTheme,
  reapply: maybeReapplyTheme,
};
