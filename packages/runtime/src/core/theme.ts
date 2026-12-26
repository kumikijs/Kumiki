import { type TokenSection, tokenRefValue, tokenValue, valueAt } from "../theme-tokens.ts";
import { getRenderingApp } from "./rendering.ts";
import { appendStyleNode, findStyleNode, styleHostEl } from "./style-root.ts";
import { type AppShape, own, type Theme } from "./types.ts";

let lastAppliedThemeName: string | null = null;

export function applyInitialTheme(app: AppShape): void {
  lastAppliedThemeName = null;
  applyThemeDefaults(app);
  lastAppliedThemeName = resolvedThemeName(app) ?? null;
}

export function resolvedThemeName(app: AppShape): string | undefined {
  const name = app.themeName ?? undefined;
  if (
    name &&
    app.themes &&
    !Object.hasOwn(app.themes, name) &&
    typeof app.live?.[name] === "string"
  ) {
    return app.live[name] as string;
  }
  return name;
}

export function maybeReapplyTheme(app: AppShape): void {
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

export function currentTheme(): Theme | null {
  const app = getRenderingApp();
  return app ? currentThemeOf(app) : null;
}

function currentThemeOf(app: AppShape): Theme | null {
  if (!app.themes) return null;
  const name = resolvedThemeName(app) || Object.keys(app.themes)[0];
  if (!name) return null;
  return app.themes[name] ?? null;
}

const FLEX_ALIGN: Record<string, string> = {
  start: "flex-start",
  end: "flex-end",
  center: "center",
  stretch: "stretch",
};

const FLEX_JUSTIFY: Record<string, string> = {
  start: "flex-start",
  end: "flex-end",
  center: "center",
  between: "space-between",
  around: "space-around",
};

/** The CSS value of a token name, or what is no token's name as it is written. */
type TokenMapper = (name: string) => string;

const named =
  (section: TokenSection): TokenMapper =>
  (name) =>
    tokenValue(currentTheme(), section, name) ?? name;

export const mapToken: TokenMapper = named("spacing");
export const mapSize: TokenMapper = named("typography.size");
export const mapRadius: TokenMapper = named("radius");
export const mapShadow: TokenMapper = named("shadow");
export const mapColor: TokenMapper = named("colors");

export function mapAlign(a: string): string {
  return own(FLEX_ALIGN, a) ?? a;
}

export function mapJustify(a: string): string {
  return own(FLEX_JUSTIFY, a) ?? a;
}

export function tokenRef(group: string, path: string[]): string {
  return tokenRefValue(currentTheme(), group, path) ?? path[path.length - 1] ?? "";
}
