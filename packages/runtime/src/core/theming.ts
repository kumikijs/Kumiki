import { asDefaults } from "./base-sheet.ts";
import { type AppStyles, drawnBy, ensureStyleNode, stylesOf } from "./style-root.ts";
import { currentThemeOf, resolvedThemeName } from "./theme.ts";
import { HOST_STYLES, themeSheet, themeText } from "./theme-sheet.ts";
import type { AppShape, Theme, ThemingImpl } from "./types.ts";

/** The app that styles a host, and what the host had of its own in the properties it styled. */
const HOSTS = new WeakMap<HTMLElement, { app: AppShape; own: Map<string, string> }>();

/** Styles `host` by `theme`, and by nothing an earlier theme gave it. */
function styleHost(app: AppShape, host: HTMLElement, theme: Theme | null): void {
  const own = HOSTS.get(host)?.own ?? new Map<string, string>();
  HOSTS.set(host, { app, own });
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

function applyTheme(app: AppShape, styles: AppStyles): void {
  const selected = resolvedThemeName(app);
  if (selected && app.themes && !(selected in app.themes)) {
    console.warn(
      `Theme "${selected}" is not declared; rendering with the built-in defaults. ` +
        `Declared themes: ${Object.keys(app.themes).join(", ") || "(none)"}`,
    );
  }
  styles.theme = selected;
  const theme = currentThemeOf(app);
  const hosts = [...(styles.hosts ?? [])];
  for (const host of hosts) styleHost(app, host, theme);
  const rules = theme ? themeSheet(theme, drawnBy(styles.key)) + hosts.map(blockRule).join("") : "";
  ensureStyleNode(`kumiki-theme-${styles.key}`, "", styles).textContent = rules;
}

// A custom element is inline until the page says otherwise, and the background of an inline element
// is not drawn behind the blocks in it.
const blockRule = ({ localName }: HTMLElement): string =>
  localName.includes("-") ? asDefaults(`${localName} { display: block }`) : "";

/** What an app that declares a theme paints from it outside its tiles: the page, and each tile's base look. */
export const theming: ThemingImpl = {
  enter(app, target) {
    const styles = stylesOf(app);
    if (!styles) return;
    styles.hosts ??= new Set();
    styles.hosts.add(styles.host ?? target);
    applyTheme(app, styles);
  },
  reapply(app) {
    const styles = stylesOf(app);
    if (styles && resolvedThemeName(app) !== styles.theme) applyTheme(app, styles);
  },
  leave(app, target, last) {
    const styles = stylesOf(app);
    if (styles?.host && !last) return;
    const host = styles?.host ?? target;
    styles?.hosts?.delete(host);
    if (HOSTS.get(host)?.app !== app) return;
    styleHost(app, host, null);
    HOSTS.delete(host);
  },
};
