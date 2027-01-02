import { BUILT_IN_BREAKPOINTS } from "@kumikijs/runtime/built-in-breakpoints";
import type { AppDef, Program, ThemeDef, ThemeValue } from "../ast.ts";
import { findCycles } from "../def-graph.ts";
import { withBases } from "../theme-base.ts";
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

/** A theme that is built on none there is (E0118), or in the end on itself (E0253). */
export function checkThemeBases(themes: readonly ThemeDef[], errors: KumikiError[]): void {
  const named = new Map(themes.map((t) => [t.name, t]));
  for (const { name, base } of themes) {
    if (base === undefined || named.has(base.name)) continue;
    errors.push({
      code: "E0118",
      kind: "undef-theme",
      message: `theme "${name}" is built on undefined theme "${base.name}"`,
      pos: base.pos,
    });
  }
  const baseOf = (name: string) => {
    const base = named.get(name)?.base;
    return base && named.has(base.name) ? [{ to: base.name, pos: base.pos }] : [];
  };
  for (const { path, pos } of findCycles(named.keys(), baseOf)) {
    errors.push({
      code: "E0253",
      kind: "theme-cycle",
      message: `theme "${path[0]}" is built on itself (${path.join(" → ")})`,
      pos,
    });
  }
}

/** The tokens of `body`, by the keys that lead to them. */
const tokensIn = (body: ThemeDef["body"], path: readonly string[] = []): string[] =>
  Object.entries(body).flatMap(([key, value]) =>
    typeof value === "object" ? tokensIn(value, [...path, key]) : [[...path, key].join(".")],
  );

/** How many of the tokens that a theme leaves out its warning names. */
const NAMED_TOKENS = 3;

/** Every text that `node` writes out, at any depth. */
function* textsIn(node: unknown): Generator<string> {
  if (typeof node !== "object" || node === null) return;
  const { kind, value } = node as { kind?: unknown; value?: unknown };
  if (kind === "Str" && typeof value === "string") yield value;
  for (const part of Object.values(node)) yield* textsIn(part);
}

/**
 * W0243 for each theme that leaves out a token of another where the slot that `app.theme` names
 * switches between them: what is drawn with it falls back to its look without a theme. One that
 * others are built on is only there for them, unless the program names it in a text.
 */
export function checkSwitchedThemes(
  { defs }: Program,
  app: AppDef | undefined,
  errors: KumikiError[],
): void {
  const { theme } = app ?? {};
  const written = defs.filter((d) => d.kind === "ThemeDef");
  const named = new Map(written.map((t) => [t.name, t]));
  if (theme === undefined || named.has(theme.name)) return;
  const bases = new Set(written.flatMap(({ base }) => base?.name ?? []));
  for (const text of bases.size > 0 ? textsIn(defs) : []) bases.delete(text);
  const isBuiltOn = ({ base }: ThemeDef, name: string): boolean => {
    const under = base && named.get(base.name);
    return under !== undefined && (under.name === name || isBuiltOn(under, name));
  };
  const switched = withBases(written).filter(({ name }) => !bases.has(name));
  const themes = switched.map((def) => ({
    def,
    // The browser's own parts follow the colors of a theme that does not say.
    tokens: new Set(tokensIn(def.body).filter((token) => token !== COLOR_SCHEME)),
  }));
  for (const { def, tokens } of themes) {
    const [most] = themes
      .map((other) => ({
        of: other.def,
        left: [...other.tokens].filter((t) => !tokens.has(t)),
      }))
      .sort((a, b) => b.left.length - a.left.length);
    if (most === undefined || most.left.length === 0) continue;
    const { of } = most;
    const more = most.left.length - NAMED_TOKENS;
    const them = most.left.length > 1 ? "them" : "it";
    const keepsBase = def.base === undefined || isBuiltOn(of, def.base.name);
    const left =
      most.left.slice(0, NAMED_TOKENS).join(", ") + (more > 0 ? ` and ${more} more` : "");
    errors.push({
      code: "W0243",
      kind: "themes-differ-in-tokens",
      severity: "warning",
      message:
        `theme "${def.name}" leaves out ${left}, which theme "${of.name}" has, so a switch between ` +
        `them changes more than the values that are written — ${
          keepsBase && !isBuiltOn(of, def.name)
            ? `build it on the other, \`theme ${def.name} = ${of.name} {…}\`, or write ${them}`
            : `write ${them} in theme "${def.name}"`
        }`,
      pos: def.pos,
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
