import { type TokenSection, tokenRefValue, tokenValue } from "../theme-tokens.ts";
import { getRenderingApp } from "./rendering.ts";
import { type AppShape, own, type Theme } from "./types.ts";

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
  evenly: "space-evenly",
};

/** The CSS value of a token name, or what is no token's name as it is written. */
type TokenMapper = (name: string) => string;

const named =
  (section: TokenSection): TokenMapper =>
  (name) =>
    tokenValue(currentTheme(), section, name) ?? name;

export const mapToken: TokenMapper = named("spacing");
export const mapSize: TokenMapper = named("typography.size");
export const mapWeight: TokenMapper = named("typography.weight");
export const mapRadius: TokenMapper = named("radius");
export const mapShadow: TokenMapper = named("shadow");
export const mapColor: TokenMapper = named("colors");

export function mapAlign(a: string): string {
  return own(FLEX_ALIGN, a) ?? a;
}

export function mapJustify(a: string): string {
  return own(FLEX_JUSTIFY, a) ?? a;
}

/**
 * Whether nothing shows through `color`, as far as its text tells: one written with an alpha counts
 * as see-through, and a gradient or an image is no color at all.
 */
export const isSolid = (color: string): boolean =>
  !/^#(?:.{4}|.{8})$|^(?:rgb|hsl)a|\/|transparent|gradient|image|url|none/i.test(color.trim());

export function tokenRef(group: string, path: string[]): string {
  return tokenRefValue(currentTheme(), group, path) ?? path[path.length - 1] ?? "";
}
