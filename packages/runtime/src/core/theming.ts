import { valueAt } from "../theme-tokens.ts";
import { asDefaults } from "./base-sheet.ts";
import { appendStyleNode, findStyleNode, styleHostEl } from "./style-root.ts";
import { currentThemeOf, resolvedThemeName } from "./theme.ts";
import type { AppShape, Theme, ThemingImpl } from "./types.ts";

/** What a theme styles the page's host with, and where it says so. */
const HOST_STYLES: readonly [property: string, ...path: string[]][] = [
  ["background", "colors", "bg"],
  ["color", "colors", "fg"],
  ["font-family", "typography", "family"],
  ["font-size", "typography", "size", "md"],
  ["line-height", "typography", "line-height"],
];

/** What each host had of its own in the properties a theme has styled since. */
const HOST_OWN = new WeakMap<HTMLElement, Map<string, string>>();

/** Styles `host` by `theme`, and by nothing an earlier theme gave it. */
function styleHost(host: HTMLElement, theme: Theme | null): void {
  const own = HOST_OWN.get(host) ?? new Map<string, string>();
  HOST_OWN.set(host, own);
  for (const [property, ...path] of HOST_STYLES) {
    const had = own.get(property);
    if (had !== undefined) host.style.setProperty(property, had);
    const value = valueAt(theme, path, false);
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
  const text = (...path: string[]): string | undefined => valueAt(theme, path, false);
  const color = (name: string, fallback: string): string => text("colors", name) ?? fallback;
  const css = document.createElement("style");
  css.id = "kumiki-theme-base";
  css.appendChild(
    document.createTextNode(
      asDefaults(`
[data-kumiki-tile="card"] {
  background: ${color("surface", "#fff")};
  border: 1px solid ${color("border", "#e0e0e0")};
  box-shadow: ${text("shadow", "sm") ?? "0 1px 2px rgba(0,0,0,0.08)"};
}
[data-kumiki-tile="button"] {
  background: ${color("surface", "#fff")};
  color: ${color("fg", "#1a1a1a")};
  border: 1px solid ${color("border", "#ddd")};
  padding: 6px 12px;
  cursor: pointer;
  border-radius: ${text("radius", "md") ?? "8px"};
}
[data-kumiki-tile="button"]:hover { filter: brightness(0.97); }
[data-kumiki-tile="input"], [data-kumiki-tile="textarea"] {
  font: inherit;
  padding: 6px 10px;
  border: 1px solid ${color("border", "#ddd")};
  border-radius: ${text("radius", "sm") ?? "4px"};
  background: ${color("surface", "#fff")};
  color: ${color("fg", "#1a1a1a")};
}
[data-kumiki-tile="input"]:focus, [data-kumiki-tile="textarea"]:focus {
  outline: 2px solid ${color("primary", "#0070f3")};
  outline-offset: 1px;
}
[data-kumiki-tile="link"] {
  color: ${color("primary", "#0070f3")};
  text-decoration: none;
}
[data-kumiki-tile="link"]:hover { text-decoration: underline; }
[data-kumiki-tile="heading"] {
  font-size: ${text("typography", "size", "xl") ?? "28px"};
  font-weight: 700;
  margin: 0 0 8px;
}
[data-kumiki-tile="markdown"] p { margin: 0 0 12px; }
`),
    ),
  );
  appendStyleNode(css);
}

/** What an app that declares a theme paints from it outside its tiles: the page, and each tile's base look. */
export const theming: ThemingImpl = {
  applyInitial: applyInitialTheme,
  reapply: maybeReapplyTheme,
};
