import { nearestName } from "@kumikijs/runtime/text-distance";
import {
  type TokenSection,
  tokenNames,
  tokenRefValue,
  tokenValue,
} from "@kumikijs/runtime/theme-tokens";
import { type Expr, literalEntries, type Pos } from "../ast.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { forEachBranch } from "./tile-props.ts";

type Shorthand = {
  readonly section: TokenSection;
  /** What the message calls a token of the section. */
  readonly token: string;
  /** Whether the prop takes a value for each breakpoint. */
  readonly responsive?: true;
  /** The words CSS itself reads there, besides the ones it reads everywhere. */
  readonly keywords: ReadonlySet<string>;
};

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/));

const CSS_WIDE = words("inherit initial unset revert revert-layer");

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

const color = { section: "colors", token: "color" } as const;
const spacing = { section: "spacing", token: "spacing", responsive: true } as const;

/** The shorthand props that name a token, and pass on as CSS what names none (style.md). */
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
  ["radius", { section: "radius", token: "radius", keywords: new Set() }],
  ["shadow", { section: "shadow", token: "shadow", keywords: words("none") }],
  ["size", { section: "typography.size", token: "font size", keywords: FONT_SIZES }],
  ["weight", { section: "typography.weight", token: "font weight", keywords: FONT_WEIGHTS }],
]);

/** The blocks of shorthands applied while the element is in a state. */
const STATE_BLOCKS = words("hover focus active disabled selected checked");

// A builtin that maps `size` itself, to the size of the thing it draws.
const OWN_SIZE = ["icon", "spinner"];

// Only a word can be a misspelt token: a theme's keys are identifiers, and `#fff`, `12px` and
// `var(--x)` are CSS on sight.
const WORD = /^[a-z_][\w-]*$/i;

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
  if (STATE_BLOCKS.has(prop)) {
    forEachBranch(value, sym, ctx, (block, scope) => {
      for (const entry of literalEntries(block) ?? []) {
        checkShorthand(entry.name, entry.value, sym, errors, scope);
      }
    });
    return;
  }
  const kinds = sym.tileKinds.merged(tile);
  if (prop === "size" && OWN_SIZE.some((kind) => kinds.has(kind))) return;
  checkShorthand(prop, value, sym, errors, ctx);
}

function checkShorthand(
  prop: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const shorthand = SHORTHANDS.get(prop.replaceAll("_", "-"));
  if (!shorthand) return;
  forEachBranch(value, sym, ctx, (v, scope) => {
    if (v.kind === "Str") checkWord(prop, shorthand, v.value, v.pos, sym, errors);
    else if (shorthand.responsive) {
      for (const at of literalEntries(v) ?? []) {
        forEachBranch(at.value, sym, scope, (w) => {
          if (w.kind === "Str") checkWord(prop, shorthand, w.value, w.pos, sym, errors);
        });
      }
    }
  });
}

function checkWord(
  prop: string,
  { section, token, keywords }: Shorthand,
  word: string,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  if (!WORD.test(word)) return;
  if (sym.shownThemes.some((theme) => tokenValue(theme, section, word) !== undefined)) return;
  const lower = word.toLowerCase();
  if (CSS_WIDE.has(lower) || keywords.has(lower)) return;
  errors.push(
    unknownToken(
      `${prop}: "${word}" names no ${token} token and CSS reads no such value there, so the browser drops it`,
      nearestToken(word, section, sym),
      pos,
    ),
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
  message: `${what}${near === null ? "" : `; did you mean "${near}"?`} (see docs/spec/style.md)`,
  pos,
});
