import { appendStyleNode, styleHostEl, styleNode } from "./style-root.ts";
import { currentThemeOf, resolvedThemeName } from "./theme.ts";
import { hostStyles, themeSheet } from "./theme-sheet.ts";
import type { AppShape, Theme, ThemingImpl } from "./types.ts";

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
  for (const [property, { own, value }] of written) {
    // What the page has given its host since is its own as well.
    if (host.style.getPropertyValue(property) !== value) continue;
    host.style.removeProperty(property);
    for (const declaration of own) host.style.setProperty(...declaration);
  }
  written.clear();
  for (const [property, value] of hostStyles(theme)) {
    const own = declared(host.style, property);
    host.style.setProperty(property, value);
    written.set(property, { own, value: host.style.getPropertyValue(property) });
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
  shared.sheet = theme ? styleNode("kumiki-theme-base", themeSheet(theme)) : undefined;
  if (shared.sheet) appendStyleNode(shared.sheet);
}

/** What an app that declares a theme paints from it outside its tiles: the page, and each tile's base look. */
export const theming: ThemingImpl = {
  applyInitial: applyTheme,
  reapply(app) {
    if (resolvedThemeName(app) !== applied.get(app)) applyTheme(app);
  },
  leave,
};
