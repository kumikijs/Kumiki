import type { ThemeDef, ThemeValue } from "./ast.ts";

type ThemeBody = ThemeDef["body"];

/**
 * `themes`, the body of each with what the themes it is built on give it. One whose base is missing,
 * or is built on it in turn, has what can be told of them.
 */
export function withBases(themes: readonly ThemeDef[]): readonly ThemeDef[] {
  const named = new Map(themes.map((t) => [t.name, t]));
  const bodyOf = (theme: ThemeDef, over: ReadonlySet<ThemeDef>): ThemeBody => {
    const base = theme.base && named.get(theme.base.name);
    if (!base || over.has(base)) return theme.body;
    return merged(bodyOf(base, new Set([...over, base])), theme.body);
  };
  return themes.map((t) => (t.base ? { ...t, body: bodyOf(t, new Set([t])) } : t));
}

const isSection = (value: ThemeValue | undefined): value is ThemeBody => typeof value === "object";

/** `base` with each token of `own` in the place of its own. */
function merged(base: ThemeBody, own: ThemeBody): ThemeBody {
  // No prototype, as a parsed body has none, so a token may be called `constructor`.
  const out: ThemeBody = Object.assign(Object.create(null), base);
  for (const [key, value] of Object.entries(own)) {
    const under = base[key];
    out[key] = isSection(under) && isSection(value) ? merged(under, value) : value;
  }
  return out;
}
