// What a design token's name resolves to. The compiler reads it too, to tell a name nothing
// resolves, so it holds no import a program without a DOM cannot load.

type TokenTree = { [k: string]: string | number | TokenTree };

/** A part of a theme whose entries a shorthand prop names. */
export type TokenSection =
  | "colors"
  | "spacing"
  | "radius"
  | "shadow"
  | "typography.size"
  | "typography.weight";

const DEFAULT_TOKENS = {
  colors: {
    muted: "#6b6b6b",
    danger: "#c4222a",
    primary: "#0063dc",
    fg: "#1a1a1a",
    surface: "#f7f7f7",
  },
  spacing: {
    xs: "4px",
    sm: "8px",
    md: "16px",
    lg: "24px",
    xl: "40px",
    xxl: "64px",
  },
  radius: {
    none: "0",
    sm: "4px",
    md: "8px",
    lg: "16px",
    pill: "999px",
  },
  shadow: {
    none: "none",
    sm: "0 1px 2px rgba(0,0,0,0.1)",
    md: "0 4px 8px rgba(0,0,0,0.1)",
    lg: "0 8px 24px rgba(0,0,0,0.15)",
  },
  typography: {
    size: {
      xs: "12px",
      sm: "14px",
      md: "16px",
      lg: "20px",
      xl: "28px",
      xxl: "40px",
    },
    weight: {
      normal: "400",
      medium: "500",
      bold: "700",
    },
  },
} satisfies TokenTree;

function entryAt(
  theme: TokenTree | null,
  path: readonly string[],
): string | number | TokenTree | undefined {
  let node: string | number | TokenTree | undefined = theme ?? undefined;
  for (const seg of path) {
    if (!node || typeof node !== "object" || Array.isArray(node)) return undefined;
    node = node[seg];
  }
  return node;
}

/**
 * The CSS value `theme` holds at `path`: a string as written, a number as pixels, or as it is where
 * it is a font weight or a line height, and `undefined` for anything else. No number is a color.
 */
export function valueAt(theme: TokenTree | null, path: readonly string[]): string | undefined {
  const entry = entryAt(theme, path);
  if (typeof entry === "string") return entry;
  const [group, scale] = path;
  if (typeof entry !== "number" || group === "colors") return undefined;
  const isBare = group === "typography" && (scale === "weight" || scale === "line-height");
  return isBare ? String(entry) : `${entry}px`;
}

/** The CSS value of the token a shorthand prop names, the built-in one where `theme` has none. */
export function tokenValue(
  theme: TokenTree | null,
  section: TokenSection,
  name: string,
): string | undefined {
  return entryValue(theme, section.split("."), name);
}

function entryValue(
  theme: TokenTree | null,
  section: readonly string[],
  name: string,
): string | undefined {
  const path = [...section, name];
  return valueAt(theme, path) ?? valueAt(DEFAULT_TOKENS, path);
}

/** The CSS value of `@group.path`, `undefined` where neither `theme` nor a built-in token has one. */
export function tokenRefValue(
  theme: TokenTree | null,
  group: string,
  path: readonly string[],
): string | undefined {
  const [scale] = path;
  const section =
    group === "typography" && (scale === "size" || scale === "weight") ? [group, scale] : [group];
  return (
    valueAt(theme, [group, ...path]) ?? entryValue(theme, section, path[path.length - 1] ?? "")
  );
}

/** Every token name `section` resolves under `theme`, its own first. */
export function tokenNames(theme: TokenTree | null, section: TokenSection): string[] {
  const path = section.split(".");
  const names = [theme, DEFAULT_TOKENS].flatMap((from) => {
    const entries = entryAt(from, path);
    return entries && typeof entries === "object" ? Object.keys(entries) : [];
  });
  return [...new Set(names)].filter((name) => tokenValue(theme, section, name) !== undefined);
}
