import { asDefaults } from "./base-sheet.ts";
import { pageState } from "./page-state.ts";
import { type AppStyles, drawnBy, stylesOf, writeSheet } from "./style-root.ts";
import { currentThemeOf, resolvedThemeName } from "./theme.ts";
import { COLOR_SCHEME, hostStyles, themeSheet } from "./theme-sheet.ts";
import type { AppShape, Theme, ThemingImpl } from "./types.ts";

type Declaration = readonly [property: string, value: string, priority: string];

/** What an element shows of a theme, and the apps with a theme that share it. */
type Shared = {
  /** The one mounted last, or the last to switch its theme, comes last. */
  apps: readonly AppShape[];
  /** Each property a theme has on the element, as it reads there, and what the element had. */
  readonly written: Map<string, { readonly own: readonly Declaration[]; readonly value: string }>;
};

const SHARED = pageState("sharedThemes", () => new WeakMap<HTMLElement, Shared>());

/** What of the page is given `property` for `host`. The window's scrollbars are the root's. */
const holderOf = (host: HTMLElement, property: string): HTMLElement =>
  property === COLOR_SCHEME && host === document.body ? document.documentElement : host;

/** Styles `host` by `theme`, and by nothing an earlier theme gave it. */
function styleHost(host: HTMLElement, { written }: Shared, theme: Theme | null): void {
  for (const [property, { own, value }] of written) {
    const { style } = holderOf(host, property);
    // What the page has given its host since is its own as well.
    if (style.getPropertyValue(property) !== value) continue;
    style.removeProperty(property);
    for (const declaration of own) style.setProperty(...declaration);
    if (style.length === 0) holderOf(host, property).removeAttribute("style");
  }
  written.clear();
  for (const [property, value] of hostStyles(theme)) {
    const { style } = holderOf(host, property);
    const own = declared(style, property);
    style.setProperty(property, value);
    written.set(property, { own, value: style.getPropertyValue(property) });
  }
}

/** What `style` declares of `property`. A `background` it has only parts of reads as nothing. */
function declared(style: CSSStyleDeclaration, property: string): Declaration[] {
  const isPart = (name: string): boolean =>
    property === "background" && name.startsWith("background-");
  const names = style.getPropertyValue(property) ? [property] : Array.from(style).filter(isPart);
  return names.map((name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)]);
}

/** Has `host` show the theme of the last of `apps` that has one. */
function show(host: HTMLElement, apps: (known: readonly AppShape[]) => readonly AppShape[]): void {
  const shared = SHARED.get(host) ?? { apps: [], written: new Map() };
  SHARED.set(host, shared);
  shared.apps = apps(shared.apps);
  styleHost(host, shared, shared.apps.map(currentThemeOf).filter(Boolean).at(-1) ?? null);
}

type Hosts = NonNullable<AppStyles["hosts"]>;

function applyTheme(app: AppShape, styles: AppStyles, hosts: Hosts): void {
  const selected = resolvedThemeName(app);
  if (selected && app.themes && !(selected in app.themes)) {
    console.warn(
      `Theme "${selected}" is not declared; rendering with the built-in defaults. ` +
        `Declared themes: ${Object.keys(app.themes).join(", ")}`,
    );
  }
  styles.theme = selected;
  const theme = currentThemeOf(app);
  const rules = theme ? themeSheet(theme, drawnBy(styles.key)) + blockRules(styles.key, hosts) : "";
  writeSheet(`kumiki-theme-${styles.key}`, rules, styles);
  for (const host of hosts.keys())
    show(host, (apps) => [...apps.filter((other) => other !== app), app]);
}

// A custom element is inline until something says otherwise, and the background of an inline element
// is not drawn behind the blocks in it. This wins over what its own shadow root says of it.
function blockRules(key: string, hosts: Hosts): string {
  const inline = [...hosts].flatMap(([{ localName }, host]) => (host.inline ? [localName] : []));
  return [...new Set(inline)]
    .map((name) =>
      asDefaults(`${name}[data-kumiki-root="${key}"]:not([hidden]) { display: block }`),
    )
    .join("");
}

const isInline = (host: HTMLElement): boolean =>
  host.localName.includes("-") &&
  (host.hasAttribute("hidden") || ["inline", ""].includes(getComputedStyle(host).display));

/** What an app that declares a theme paints from it outside its tiles: the page, and each tile's base look. */
export const theming: ThemingImpl = {
  enter(app, target) {
    const styles = stylesOf(app);
    if (!styles || Object.keys(app.themes ?? {}).length === 0) return;
    styles.hosts ??= new Map();
    const host = styles.host ?? target;
    if (!styles.hosts.has(host)) styles.hosts.set(host, { inline: isInline(host) });
    applyTheme(app, styles, styles.hosts);
  },
  reapply(app) {
    const styles = stylesOf(app);
    if (!styles?.hosts || resolvedThemeName(app) === styles.theme) return;
    applyTheme(app, styles, styles.hosts);
  },
  leave(app, target, last) {
    const styles = stylesOf(app);
    if (styles?.host && !last) return;
    const host = styles?.host ?? target;
    if (styles?.hosts?.delete(host)) show(host, (apps) => apps.filter((other) => other !== app));
  },
};
