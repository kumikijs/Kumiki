import { getRenderingApp } from "./rendering.ts";
import { type AppShape, own, type Theme, type ThemeValue } from "./types.ts";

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

/**
 * The CSS value `theme` holds at `path`: a string as written, a number as pixels when
 * `numbers` allows it, and `undefined` for anything else or nothing.
 */
export function valueAt(
  theme: Theme | null,
  path: readonly string[],
  numbers = true,
): string | undefined {
  let node: ThemeValue | undefined = theme ?? undefined;
  for (const seg of path) {
    if (!node || typeof node !== "object" || Array.isArray(node)) return undefined;
    node = (node as Record<string, ThemeValue>)[seg];
  }
  if (typeof node === "string") return node;
  return numbers && typeof node === "number" ? `${node}px` : undefined;
}

export function currentTheme(): Theme | null {
  const app = getRenderingApp();
  return app ? currentThemeOf(app) : null;
}

export function currentThemeOf(app: AppShape): Theme | null {
  if (!app.themes) return null;
  const name = resolvedThemeName(app) || Object.keys(app.themes)[0];
  if (!name) return null;
  return app.themes[name] ?? null;
}

const SPACING: Record<string, string> = {
  xs: "4px",
  sm: "8px",
  md: "16px",
  lg: "24px",
  xl: "40px",
  xxl: "64px",
};

const FONT_SIZES: Record<string, string> = {
  sm: "14px",
  md: "16px",
  lg: "20px",
  xl: "28px",
  xxl: "40px",
};

const RADII: Record<string, string> = {
  none: "0",
  sm: "4px",
  md: "8px",
  lg: "16px",
  pill: "999px",
};

const SHADOWS: Record<string, string> = {
  none: "none",
  sm: "0 1px 2px rgba(0,0,0,0.1)",
  md: "0 4px 8px rgba(0,0,0,0.1)",
  lg: "0 8px 24px rgba(0,0,0,0.15)",
};

const COLORS: Record<string, string> = {
  muted: "#888",
  danger: "#c4222a",
  primary: "#0070f3",
  fg: "#1a1a1a",
  surface: "#f7f7f7",
};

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

export function mapToken(t: string): string {
  return valueAt(currentTheme(), ["spacing", t]) ?? own(SPACING, t) ?? t;
}

export function mapSize(s: string): string {
  return valueAt(currentTheme(), ["typography", "size", s]) ?? own(FONT_SIZES, s) ?? s;
}

export function mapRadius(r: string): string {
  return valueAt(currentTheme(), ["radius", r]) ?? own(RADII, r) ?? r;
}

export function mapShadow(s: string): string {
  return valueAt(currentTheme(), ["shadow", s]) ?? own(SHADOWS, s) ?? s;
}

export function mapColor(c: string): string {
  return valueAt(currentTheme(), ["colors", c], false) ?? own(COLORS, c) ?? c;
}

export function mapAlign(a: string): string {
  return own(FLEX_ALIGN, a) ?? a;
}

export function mapJustify(a: string): string {
  return own(FLEX_JUSTIFY, a) ?? a;
}

export function tokenRef(group: string, path: string[]): string {
  const themed = valueAt(currentTheme(), [group, ...path]);
  if (themed !== undefined) return themed;
  const last = path[path.length - 1] ?? "";
  if (group === "colors") return mapColor(last);
  if (group === "spacing") return mapToken(last);
  if (group === "radius") return mapRadius(last);
  if (group === "shadow") return mapShadow(last);
  if (group === "typography" && path[0] === "size") return mapSize(last);
  return valueAt(currentTheme(), [group, last]) ?? last;
}
