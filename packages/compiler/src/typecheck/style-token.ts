import { nearestName } from "@kumikijs/runtime/text-distance";
import {
  type TokenSection,
  tokenNames,
  tokenRefValue,
  tokenValue,
} from "@kumikijs/runtime/theme-tokens";
import type { Expr, Pos } from "../ast.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import type { ShownTheme } from "./theme.ts";
import { forEachPropValue, forEachStyleProp } from "./written-prop.ts";

type Shorthand = {
  /** What names a value there beside the words, and what the message calls one of those. */
  readonly tokens?: { readonly section: TokenSection; readonly token: string };
  /** The words CSS itself reads there, besides the ones it reads everywhere. */
  readonly keywords: ReadonlySet<string>;
  /** What a number means there, where a text of digits alone means nothing. */
  readonly number?: string;
};

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/));

/** The words CSS reads for any property. */
export const CSS_WIDE = words("inherit initial unset revert revert-layer");

// The named colors and the system colors of CSS Color Module Level 4.
const CSS_COLORS = words(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
  brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan
  darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen
  darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
  darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite
  forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew
  hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue
  lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon
  lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime
  limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple
  mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue
  mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum
  powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen
  seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal
  thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor
  accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext field
  fieldtext graytext highlight highlighttext linktext mark marktext selecteditem selecteditemtext
  visitedtext`,
);

const FONT_SIZES = words(
  "xx-small x-small small medium large x-large xx-large xxx-large smaller larger math",
);

const FONT_WEIGHTS = words("normal bold bolder lighter");

const color = { tokens: { section: "colors", token: "color" } } as const;
const px = { number: "px" } as const;
const spacing = { ...px, tokens: { section: "spacing", token: "spacing" } } as const;
const SIZE = {
  ...px,
  keywords: words("full auto min-content max-content fit-content stretch none"),
};
const TRACKS = {
  number: "a share or a count",
  keywords: words("auto min-content max-content none subgrid masonry"),
};

/** The props that name a token or pass on as CSS what they are written with. */
const SHORTHANDS: ReadonlyMap<string, Shorthand> = new Map<string, Shorthand>([
  // `bg` is written as `background`, which takes `none` as well.
  ["bg", { ...color, keywords: new Set([...CSS_COLORS, "none"]) }],
  ["color", { ...color, keywords: CSS_COLORS }],
  ["pad", { ...spacing, keywords: new Set() }],
  ["pad-x", { ...spacing, keywords: new Set() }],
  ["pad-y", { ...spacing, keywords: new Set() }],
  ["gap", { ...spacing, keywords: words("normal") }],
  ["gap-x", { ...spacing, keywords: words("normal") }],
  ["gap-y", { ...spacing, keywords: words("normal") }],
  ["radius", { ...px, tokens: { section: "radius", token: "radius" }, keywords: new Set() }],
  ["shadow", { tokens: { section: "shadow", token: "shadow" }, keywords: words("none") }],
  [
    "size",
    { ...px, tokens: { section: "typography.size", token: "font size" }, keywords: FONT_SIZES },
  ],
  [
    "weight",
    { tokens: { section: "typography.weight", token: "font weight" }, keywords: FONT_WEIGHTS },
  ],
  ...["w", "h", "min-w", "min-h", "max-w", "max-h"].map((prop) => [prop, SIZE] as const),
  ["cols", TRACKS],
  ["rows", TRACKS],
]);

// A builtin that maps `size` itself, to the size of the thing it draws.
const OWN_SIZE = ["icon", "spinner"];

// Only a word can be a misspelt token: a theme's keys are identifiers, and `#fff`, `12px` and
// `var(--x)` are CSS on sight.
const WORD = /^[a-z_][\w-]*$/i;

const NUMBER = /^(\d+(\.\d+)?|\.\d+)$/;

/**
 * Warns (W0224) on a text a shorthand prop of the tile `tile` is written with, on its own or in a
 * state's block, that names no token and that CSS reads as nothing there, so that the browser drops
 * it. A user tile's call site is merged onto what the tile renders, which reads it the same way.
 */
export function checkShorthandTokens(
  tile: string,
  prop: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const kinds = sym.tileKinds.merged(tile);
  if (prop === "size" && OWN_SIZE.some((kind) => kinds.has(kind))) return;
  if ((prop === "cols" || prop === "rows") && !kinds.has("grid")) return;
  forEachStyleProp(prop, value, sym, ctx, (name, of, scope) => {
    const shorthand = SHORTHANDS.get(name.replaceAll("_", "-"));
    if (!shorthand) return;
    forEachPropValue(of, sym, scope, (v) => {
      for (const at of v.kind === "ListLit" ? v.items : [v]) {
        if (at.kind === "Str") checkWord(name, shorthand, at.value, at.pos, sym, errors);
      }
    });
  });
}

function checkWord(
  prop: string,
  { tokens, keywords, number }: Shorthand,
  word: string,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const unread = "CSS reads no such value there, so the browser drops it";
  if (number !== undefined && NUMBER.test(word) && Number(word) !== 0) {
    const fix = `write ${word} without quotes for ${number}`;
    errors.push(unknownToken(`${prop}: "${word}" has no unit: ${unread}; ${fix}`, null, pos));
    return;
  }
  if (!WORD.test(word)) return;
  const names = (theme: ShownTheme): boolean =>
    tokens !== undefined && tokenValue(theme, tokens.section, word) !== undefined;
  if (sym.shownThemes.some(names)) return;
  const lower = word.toLowerCase();
  if (CSS_WIDE.has(lower) || keywords.has(lower)) return;
  errors.push(
    tokens
      ? unknownToken(
          `${prop}: "${word}" names no ${tokens.token} token and ${unread}`,
          nearestToken(word, tokens.section, sym),
          pos,
        )
      : unknownToken(`${prop}: "${word}" is no size: ${unread}`, nearestName(word, keywords), pos),
  );
}

/** Warns (W0224) on an `@group.name` neither a theme the program renders with nor a built-in token has. */
export function checkTokenRef(
  e: Expr & { kind: "TokenRef" },
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  if (sym.shownThemes.some((theme) => tokenRefValue(theme, e.group, e.path) !== undefined)) return;
  const written = [e.group, ...e.path];
  const section = SECTIONS.find((s) => s === written.slice(0, -1).join("."));
  const name = e.path.at(-1) ?? "";
  errors.push(
    unknownToken(
      `@${written.join(".")} names no token, so the browser drops what it is written for`,
      section === undefined ? null : nearestToken(name, section, sym),
      e.pos,
    ),
  );
}

const SECTIONS: readonly TokenSection[] = [
  "colors",
  "spacing",
  "radius",
  "shadow",
  "typography.size",
  "typography.weight",
];

function nearestToken(word: string, section: TokenSection, sym: SymbolTable): string | null {
  return nearestName(
    word,
    sym.shownThemes.flatMap((theme) => tokenNames(theme, section)),
  );
}

const unknownToken = (what: string, near: string | null, pos: Pos): KumikiError => ({
  code: "W0224",
  kind: "unknown-style-token",
  severity: "warning",
  message: `${what}${near === null ? "" : `; did you mean "${near}"?`}`,
  pos,
});
