import { BUILT_IN_BREAKPOINTS } from "@kumikijs/runtime/built-in-breakpoints";
import type { AppDef, ThemeDef, ThemeValue } from "../ast.ts";
import type { KumikiError } from "./context.ts";

/** A section whose entries are lengths of 0 or more: the keys that lead to it, and the message for a negative one. */
type NonNegativeSection = {
  section: readonly string[];
  describe: (theme: string, key: string, n: number) => string;
};

const NON_NEGATIVE: readonly NonNegativeSection[] = [
  {
    section: ["spacing"],
    describe: (theme, key, n) =>
      `theme "${theme}": spacing "${key}" is ${n}, but a spacing token is 0 or more — pad and gap drop a negative length; write a negative margin in the tile's own style block`,
  },
  {
    section: ["radius"],
    describe: (theme, key, n) =>
      `theme "${theme}": radius "${key}" is ${n}, but a radius token is 0 or more — radius drops a negative length; write a length of 0 or more`,
  },
  {
    section: ["typography", "size"],
    describe: (theme, key, n) =>
      `theme "${theme}": typography size "${key}" is ${n}, but a font size token is 0 or more — size drops a negative font size; write a font size of 0 or more`,
  },
  {
    section: ["breakpoints"],
    describe: (theme, key, n) =>
      `theme "${theme}": breakpoint "${key}" is ${n}, and a minimum viewport width cannot be negative, so "${key}" is not a breakpoint at all — write a width of 0 or more`,
  },
];

/** The checked section that `path` is a direct entry of, if any. */
function nonNegativeSectionOf(path: readonly string[]): NonNegativeSection | undefined {
  return NON_NEGATIVE.find(
    ({ section }) =>
      path.length === section.length + 1 && section.every((name, i) => path[i] === name),
  );
}

const COLOR_SCHEME = "color-scheme";
const SCHEMES: ReadonlySet<string> = new Set(["light", "dark", "only", "normal"]);

const isScheme = (value: ThemeValue): boolean =>
  typeof value === "string" && value.split(/\s+/).every((word) => SCHEMES.has(word));

/**
 * A negative number written as a spacing token, a radius, a font size or a breakpoint width (E0239),
 * and a `color-scheme` that CSS does not read (W0224).
 */
export function checkTheme(def: ThemeDef, errors: KumikiError[]): void {
  for (const { path, value, pos } of def.leaves) {
    if (path[0] === COLOR_SCHEME && (path.length > 1 || !isScheme(value))) {
      errors.push({
        code: "W0224",
        kind: "unknown-style-token",
        severity: "warning",
        message: `theme "${def.name}": color-scheme is ${path.length > 1 ? "a record" : JSON.stringify(value)}, so the browser draws its own parts as if it were not there — write "dark" or "light"`,
        pos,
      });
    }
    if (typeof value !== "number" || value >= 0) continue;
    const rule = nonNegativeSectionOf(path);
    const key = path.at(-1);
    if (!rule || key === undefined) continue;
    errors.push({
      code: "E0239",
      kind: "negative-theme-length",
      message: rule.describe(def.name, key, value),
      pos,
    });
  }
}

/** What a value for each breakpoint is keyed by: `base`, and the breakpoints of any of the `themes`. */
export function widthKeys(themes: readonly ThemeDef[]): ReadonlySet<string> {
  const declared = themes.flatMap(({ body: { breakpoints } }) =>
    typeof breakpoints === "object" ? Object.keys(breakpoints) : [],
  );
  return new Set(["base", ...Object.keys(BUILT_IN_BREAKPOINTS), ...declared]);
}

/** A theme's body, or `null` for no theme at all. */
export type ShownTheme = { [k: string]: ThemeValue } | null;

/**
 * The themes a program may render with, as the runtime picks one: the theme `app.theme` names, any
 * of them where it names a slot, and the first one declared where it is left out. A program with no
 * app may be rendered with any of its own.
 */
export function shownThemes(
  themes: readonly ThemeDef[],
  app: AppDef | undefined,
): readonly ShownTheme[] {
  const [first] = themes;
  if (first === undefined) return [null];
  if (app === undefined) return themes.map((t) => t.body);
  if (app.theme === undefined) return [first.body];
  const picked = themes.filter((t) => t.name === app.theme?.name);
  return (picked.length > 0 ? picked : themes).map((t) => t.body);
}
