import { valueAt } from "../theme-tokens.ts";
import { appendStyleNode, styleHostEl } from "./style-root.ts";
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

type Declaration = readonly [property: string, value: string, priority: string];

/** What the page's host shows of a theme, and the apps with a theme that share it. */
type Shared = {
  /** The one mounted last, or the last to switch its theme, comes last. */
  apps: readonly AppShape[];
  /** Each property a theme has on the host, as the host reads it, and what the host had there. */
  readonly written: Map<string, { readonly own: readonly Declaration[]; readonly value: string }>;
  sheet: HTMLStyleElement | undefined;
};

const SHARED = new WeakMap<HTMLElement, Shared>();

/** Styles `host` by `theme`, and by nothing an earlier theme gave it. */
function styleHost(host: HTMLElement, { written }: Shared, theme: Theme | null): void {
  for (const [property, ...path] of HOST_STYLES) {
    const { own, value: was } = written.get(property) ?? {};
    // What the page has given its host since is its own as well.
    if (own && host.style.getPropertyValue(property) === was) {
      host.style.removeProperty(property);
      for (const declaration of own) host.style.setProperty(...declaration);
    }
    written.delete(property);
    const value = valueAt(theme, path, false);
    if (value === undefined) continue;
    const had = declared(host.style, property);
    host.style.setProperty(property, value);
    written.set(property, { own: had, value: host.style.getPropertyValue(property) });
  }
}

/** What `style` declares of `property`. A `background` it has only parts of reads as nothing. */
function declared(style: CSSStyleDeclaration, property: string): Declaration[] {
  const isPart = (name: string): boolean =>
    property === "background" && name.startsWith("background-");
  const names = style.getPropertyValue(property) ? [property] : Array.from(style).filter(isPart);
  return names.map((name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)]);
}

/** The name of the theme each app was last styled by. */
const applied = new WeakMap<AppShape, string | undefined>();

const hasThemes = (app: AppShape): boolean => Object.keys(app.themes ?? {}).length > 0;

function applyTheme(app: AppShape): void {
  if (!hasThemes(app)) return;
  const selected = resolvedThemeName(app);
  applied.set(app, selected);
  if (selected && app.themes && !(selected in app.themes)) {
    console.warn(
      `Theme "${selected}" is not declared; rendering with the built-in defaults. ` +
        `Declared themes: ${Object.keys(app.themes).join(", ")}`,
    );
  }
  const host = styleHostEl();
  const shared = SHARED.get(host) ?? { apps: [], written: new Map(), sheet: undefined };
  SHARED.set(host, shared);
  shared.apps = [...shared.apps.filter((other) => other !== app), app];
  show(host, shared);
}

function leave(app: AppShape): void {
  const host = styleHostEl();
  const shared = SHARED.get(host);
  if (!shared?.apps.includes(app)) return;
  shared.apps = shared.apps.filter((other) => other !== app);
  show(host, shared);
}

/** Has the host, and the tiles under the sheet, show the theme of the last app that has one. */
function show(host: HTMLElement, shared: Shared): void {
  const theme = shared.apps.map(currentThemeOf).filter(Boolean).at(-1) ?? null;
  styleHost(host, shared, theme);
  shared.sheet?.remove();
  shared.sheet = theme ? themeSheet(theme) : undefined;
  if (shared.sheet) appendStyleNode(shared.sheet);
}

function themeSheet(theme: Theme): HTMLStyleElement {
  const text = (...path: string[]): string | undefined => valueAt(theme, path, false);
  const color = (name: string, fallback: string): string => text("colors", name) ?? fallback;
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
  return css;
}

/** What an app that declares a theme paints from it outside its tiles: the page, and each tile's base look. */
export const theming: ThemingImpl = {
  applyInitial: applyTheme,
  reapply(app) {
    if (resolvedThemeName(app) !== applied.get(app)) applyTheme(app);
  },
  leave,
};
