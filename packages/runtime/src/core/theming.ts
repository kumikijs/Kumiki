import { valueAt } from "../theme-tokens.ts";
import { appendStyleNode, findStyleNode, styleHostEl } from "./style-root.ts";
import { currentThemeOf, resolvedThemeName } from "./theme.ts";
import type { AppShape, ThemingImpl } from "./types.ts";

let lastAppliedThemeName: string | null = null;

function applyInitialTheme(app: AppShape): void {
  lastAppliedThemeName = null;
  applyThemeDefaults(app);
  lastAppliedThemeName = resolvedThemeName(app) ?? null;
}

function maybeReapplyTheme(app: AppShape): void {
  const name = resolvedThemeName(app);
  if (name === lastAppliedThemeName) return;
  lastAppliedThemeName = name ?? null;
  applyThemeDefaults(app);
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
  if (!theme) return;
  const text = (...path: string[]): string | undefined => valueAt(theme, path, false);
  const color = (name: string, fallback: string): string => text("colors", name) ?? fallback;
  const host = styleHostEl();
  const bg = text("colors", "bg");
  if (bg !== undefined) host.style.background = bg;
  const fg = text("colors", "fg");
  if (fg !== undefined) host.style.color = fg;
  const family = text("typography", "family");
  if (family !== undefined) host.style.fontFamily = family;
  const size = text("typography", "size", "md");
  if (size !== undefined) host.style.fontSize = size;
  const lineHeight = text("typography", "line-height");
  if (lineHeight !== undefined) host.style.lineHeight = lineHeight;
  findStyleNode("kumiki-theme-base")?.remove();
  const css = document.createElement("style");
  css.id = "kumiki-theme-base";
  css.appendChild(
    document.createTextNode(`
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
  );
  appendStyleNode(css);
}

/** What an app that declares a theme paints from it outside its tiles: the page, and each tile's base look. */
export const theming: ThemingImpl = {
  applyInitial: applyInitialTheme,
  reapply: maybeReapplyTheme,
};
