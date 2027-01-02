import { BUILT_IN_BREAKPOINTS } from "./built-in-breakpoints.ts";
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
  type TileProps,
  tileStyleDecls,
} from "./core.ts";
import { cssOf, readOffElement, ruleSet } from "./style-rules.ts";

type Breakpoint = { readonly name: string; readonly width: string; readonly fixed: boolean };

/** The breakpoints of the active theme, narrowest first. */
function breakpoints(): Breakpoint[] {
  const declared = mapOf(currentTheme()?.breakpoints);
  return Object.entries({ ...BUILT_IN_BREAKPOINTS, ...declared })
    .flatMap(([name, width]) => {
      const [, n, unit = "px"] =
        /^(\d+(?:\.\d+)?|\.\d+)(px|rem|em)?$/.exec(String(width).trim()) ?? [];
      if (n === undefined) return [];
      const fixed = unit === "px";
      return [{ name, width: `${n}${unit}`, fixed, px: Number(n) * (fixed ? 1 : 16) }];
    })
    .sort((a, b) => a.px - b.px);
}

/** The value of a prop where the window has reached the breakpoints `reached`, the widest first. */
const pickAt =
  (reached: readonly Breakpoint[]): ResponsivePick =>
  (raw) => {
    const map = mapOf(raw);
    const at = map && reached.find(({ name }) => map[name] !== undefined);
    return at === undefined ? pickBaseValue(raw) : map?.[at.name];
  };

function bands(declsAt: (pick: ResponsivePick) => StyleDecl[]): [Band, ...Band[]] {
  const named = new Set<string>();
  const base = declsAt((raw) => {
    for (const name of Object.keys(mapOf(raw) ?? {})) named.add(name);
    return pickBaseValue(raw);
  });
  const steps = named.size > 0 ? breakpoints().filter(({ name }) => named.has(name)) : [];
  // The next one in px and the next in rem, either of which may be the narrower in a browser whose
  // font is not 16px. Any other is wider than one of these.
  const upTo = (rest: readonly Breakpoint[]): string[] =>
    [rest.find(({ fixed }) => fixed), rest.find(({ fixed }) => !fixed)].flatMap((step) =>
      step ? [step.width] : [],
    );
  return [
    { below: upTo(steps), decls: base },
    ...steps.map(({ width }, i) => ({
      from: width,
      below: upTo(steps.slice(i + 1)),
      decls: declsAt(pickAt(steps.slice(0, i + 1).reverse())),
    })),
  ];
}

const within = ({ from, below }: Band, rule: string): string =>
  [
    ...(from === undefined ? [] : [`(min-width: ${from})`]),
    ...below.map((width) => `not all and (min-width: ${width})`),
  ].reduceRight((inner, query) => `@media ${query} { ${inner} }`, rule);

/** The tiles that `open=` shows and hides: one hidden while it is open would still hold the focus. */
const OPENED = new Set<string | undefined>(["modal", "drawer", "popover"]);

/** The properties that a shorthand writes together with its longhands, by the name they share. */
const familyOf = (property: string): string | undefined =>
  property.endsWith("-gap") ? "gap" : property.split("-")[0];

/** Hides an element whatever `display` its renderer writes on it. */
const HIDDEN: StyleDecl = ["display", "none !important"];

/**
 * What a tile's props write in the style of its element, which is what they come to at every width,
 * and a band for each width where they come to something else or hide it.
 */
export function tileStyle(
  props: TileProps | undefined,
  kind: string | undefined,
): { own: StyleDecl[]; bands: Band[] } {
  const hidden = OPENED.has(kind) ? undefined : props?.hidden;
  const all = bands((pick) => {
    const decls = tileStyleDecls(props, pick, kind);
    return pick(hidden) === true ? [...decls, HIDDEN] : decls;
  });
  const [base] = all;
  const hides = base.decls.includes(HIDDEN);
  if (all.length === 1 && !hides) return { own: base.decls, bands: [] };
  const familiesOf = (decls: StyleDecl[]) => {
    const texts = new Map<string | undefined, string>();
    for (const [name, value] of decls) {
      const family = familyOf(name);
      texts.set(family, `${texts.get(family) ?? ""}${name}: ${value}; `);
    }
    return texts;
  };
  const [atBase, ...above] = all.map(({ decls }) => familiesOf(decls));
  const steady = new Set(atBase?.keys());
  if (hides) steady.delete(familyOf(HIDDEN[0]));
  for (const [family, text] of atBase ?? []) {
    if (above.some((texts) => texts.get(family) !== text)) steady.delete(family);
  }
  const isSteady = ([name]: StyleDecl): boolean => steady.has(familyOf(name));
  const following = all.map((band) => ({
    ...band,
    decls: band.decls.filter((decl) => !isSteady(decl)),
  }));
  return {
    own: base.decls.filter(isSteady),
    bands: following.some(({ decls }) => decls.length > 0) ? following : [],
  };
}

/** Each declaration of `bands` as `ready` has it, with those that hide the element as they are. */
export const mapDecls = (
  bands: readonly Band[],
  ready: (decl: StyleDecl, name: string) => StyleDecl[],
): Band[] =>
  bands.map((band, i) => ({
    ...band,
    decls: band.decls.flatMap((decl, j) =>
      decl === HIDDEN ? [decl] : ready(decl, `--kumiki-${i}-${j}`),
    ),
  }));

/** The attribute that says by which rules an element is styled. */
export const STYLED_BY = "data-kumiki-style";

const marked = (name: string): string => `[${STYLED_BY}="${name}"]`;

/** The elements that are marked with `name`, ranking as an element's own style does. */
export const styledBy = (name: string): string => `:is(${marked(name)}, #_#_#_)`;

/**
 * The rules by which `bands` style the elements that are marked with `name`. They rank as an
 * element's own style does, over any selector of the page and under an animation.
 */
export function bandRules(bands: readonly Band[], name: string): string {
  return bands
    .filter(({ decls }) => decls.length > 0)
    .map((band) => {
      // The layer that an `overlay` lays over its first child would still take what is meant for that.
      const layer = band.decls.includes(HIDDEN)
        ? ` [data-kumiki-tile="overlay-layer"]:has(> * > ${marked(name)}) { display: none !important }`
        : "";
      return `${within(band, `${styledBy(name)} { ${cssOf(band.decls)} }${layer}`)}\n`;
    })
    .join("");
}

/**
 * What a prop with a value for each breakpoint does: the style it has at each width is a rule. The
 * values stand on the element, so that one which changes leaves the rules as they are.
 */
export const breakpointStyles: BreakpointsImpl = {
  apply(el, props, kind, was) {
    const styles = stylesOf(getRenderingApp());
    if (!styles) return tileStyleDecls(props, pickBaseValue, kind);
    const { own, bands } = tileStyle(props, kind);
    if (bands.length === 0) {
      if (el.dataset.kumikiStyle !== undefined) delete el.dataset.kumikiStyle;
      return own;
    }
    const drawn = (property: string): boolean =>
      el.style.getPropertyValue(property) !== "" && !was.some(([name]) => name === property);
    const values: StyleDecl[] = [];
    const rules = mapDecls(bands, (decl, name) =>
      readOffElement(decl, name, values, drawn(decl[0]) ? " !important" : ""),
    );
    el.dataset.kumikiStyle = ruleSet(styles, "widths", JSON.stringify(rules), (name) =>
      bandRules(rules, name),
    );
    return [...own, ...values];
  },
  bands,
  within,
};
