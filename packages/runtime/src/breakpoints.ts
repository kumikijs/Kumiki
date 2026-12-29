import {
  type Band,
  type BreakpointsImpl,
  currentTheme,
  getRenderingApp,
  mapOf,
  pickBaseValue,
  type ResponsivePick,
  type StyleDecl,
  stylesOf,
  type Theme,
  type TileProps,
  tileStyleDecls,
} from "./core.ts";
import { importantCss, ruleSet } from "./style-rules.ts";

/** The breakpoints a theme that declares none of its own gets. */
const DEFAULT_BREAKPOINTS: Theme = { sm: "640px", md: "768px", lg: "1024px", xl: "1280px" };

/** Each breakpoint of the active theme with the width it starts at, narrowest first. */
function breakpoints(): [name: string, width: string][] {
  const declared = mapOf(currentTheme()?.breakpoints);
  return Object.entries({ ...DEFAULT_BREAKPOINTS, ...declared })
    .flatMap(([name, width]) => {
      const [, n, unit = "px"] =
        /^(\d+(?:\.\d+)?|\.\d+)(px|rem|em)?$/.exec(String(width).trim()) ?? [];
      if (n === undefined) return [];
      return [{ name, width: `${n}${unit}`, px: Number(n) * (unit === "px" ? 1 : 16) }];
    })
    .sort((a, b) => a.px - b.px)
    .map(({ name, width }) => [name, width]);
}

/** The value of a prop where the window has reached the breakpoints `reached`, the widest first. */
const pickAt =
  (reached: readonly string[]): ResponsivePick =>
  (raw) => {
    const map = mapOf(raw);
    const at = map && reached.find((name) => map[name] !== undefined);
    return at === undefined ? pickBaseValue(raw) : map?.[at];
  };

function bands(declsAt: (pick: ResponsivePick) => StyleDecl[]): [Band, ...Band[]] {
  const named = new Set<string>();
  let last: Band = {
    decls: declsAt((raw) => {
      for (const name of Object.keys(mapOf(raw) ?? {})) named.add(name);
      return pickBaseValue(raw);
    }),
  };
  const out: [Band, ...Band[]] = [last];
  if (named.size === 0) return out;
  const reached: string[] = [];
  for (const [name, width] of breakpoints()) {
    if (!named.has(name)) continue;
    reached.unshift(name);
    const decls = declsAt(pickAt(reached));
    if (JSON.stringify(decls) === JSON.stringify(last.decls)) continue;
    last.below = width;
    last = { from: width, decls };
    out.push(last);
  }
  return out;
}

function within({ from, below }: Band, rule: string): string {
  const narrower =
    below === undefined ? rule : `@media not all and (min-width: ${below}) { ${rule} }`;
  return from === undefined ? narrower : `@media (min-width: ${from}) { ${narrower} }`;
}

/** The tiles that `open=` shows and hides: one hidden while it is open would still hold the focus. */
const OPENED = new Set<string | undefined>(["modal", "drawer", "popover"]);

/**
 * How a tile's element is styled: by its `own` style, or by a rule for each of `bands`. A renderer
 * writes `display` on the element, so only a rule hides it and gives it back.
 */
export function tileStyle(
  props: TileProps | undefined,
  kind: string | undefined,
): { own: StyleDecl[]; bands: Band[] } {
  const hidden = OPENED.has(kind) ? undefined : props?.hidden;
  const all = bands((pick) => [
    ...tileStyleDecls(props, pick, kind),
    ...(pick(hidden) === true ? [["display", "none"] satisfies StyleDecl] : []),
  ]);
  const ruled = all.length > 1 || pickBaseValue(hidden) === true;
  return ruled ? { own: [], bands: all } : { own: all[0].decls, bands: [] };
}

/** The rules by which `bands` style the elements that are marked with `name`. */
export function bandRules(
  bands: readonly Band[],
  name: string,
  css: (decls: StyleDecl[]) => string,
): string {
  // The element's own style gives way to an `!important` rule, and this one to the more specific
  // rule of a state.
  const rule = (decls: StyleDecl[]) => `:where([data-kumiki-style="${name}"]) { ${css(decls)} }`;
  return bands.map((band) => `${within(band, rule(band.decls))}\n`).join("");
}

/** What a prop with a value for each breakpoint does: the style it has at each width is a rule. */
export const breakpointStyles: BreakpointsImpl = {
  apply(el, props, kind) {
    const { own, bands } = tileStyle(props, kind);
    const styles = stylesOf(getRenderingApp());
    if (styles && bands.length > 0) {
      el.dataset.kumikiStyle = ruleSet(styles, "widths", JSON.stringify(bands), (name) =>
        bandRules(bands, name, importantCss),
      );
    } else if (el.dataset.kumikiStyle !== undefined) delete el.dataset.kumikiStyle;
    return own;
  },
  bands,
  within,
};
