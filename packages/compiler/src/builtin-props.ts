// No renderer reads a text as the value it spells: `open="false"` is a non-empty text and renders
// the modal open, `disabled="true"` leaves the button enabled, and a `List(Text)` of options renders
// an "undefined" option per entry. So the checker holds each value to its type (E0201). Spec: the
// tables of props in docs/spec/stdlib.

import { INPUT_ELEMENTS } from "./builtins.ts";
import { isDataAttr } from "./data-attrs.ts";
import { SURFACES, TAKES_FOCUS } from "./ui-lifts.ts";

/**
 * `Options` is a `select`'s option list: records with a `Text` `label` and a `value`, and maybe more.
 * `Element` is the name of one of `CONTAINER_ELEMENTS`, `TextMap` a `Map(Text, Text)`, and `KeyedTexts`
 * one whose keys may each hold a `List(Text)`.
 * `ResponsiveBool` is a `Bool`, or a block that gives one for each breakpoint, and `ResponsiveText`
 * the same of a `Text`. `Tracks` is one value for the columns of a grid, or a list of their sizes,
 * and may be given for each breakpoint too.
 */
export type BuiltinPropType =
  | "Bool"
  | "ResponsiveBool"
  | "Text"
  | "ResponsiveText"
  | "Tracks"
  | "Float"
  | "Options"
  | "Style"
  | "Element"
  | "TextMap"
  | "KeyedTexts";

/** The elements `as` picks from: a container is drawn as a `div` for any other name. */
export const CONTAINER_ELEMENTS = [
  "div",
  "section",
  "header",
  "nav",
  "main",
  "footer",
  "aside",
  "article",
  "output",
] as const;

/** The structural tiles that render a `div` around their children. */
const DIV_CONTAINERS = [
  "page",
  "region",
  "row",
  "column",
  "stack",
  "grid",
  "box",
  "card",
  "panel",
  "scroll",
];

/** The tiles that stand their children in a line. */
const LINES = ["page", "column", "stack", "row"];

/** The tiles that do so once a prop places the children, in a column. */
const LINES_ONCE_PLACED = ["box", "card", "panel", "region", "form", "fieldset", "list"];

const PLACES_CHILDREN = [...LINES, ...LINES_ONCE_PLACED, "grid"];

/** The tiles whose text `align` aligns. */
const LINES_OF_TEXT = ["text", "heading", "label", "link", "markdown", "table-cell"];

/** The controls that hold a value the browser can find missing. */
const REQUIRABLE = ["input", "textarea", "select", "check", "radio", "switch"];

/** What a tile can come up beside another at. */
const SIDES = ["top", "bottom", "left", "right"];

/** The words that a prop has a meaning for, where any other does nothing. */
export type Words = {
  readonly words: readonly string[];
  /** The CSS property it becomes, and the words of that one, which it passes on. */
  readonly css?: { readonly property: string; readonly words: readonly string[] };
};

type BuiltinPropRow = Partial<Words> & {
  readonly props: readonly string[];
  /** None for a prop that takes a value of any type. */
  readonly type?: BuiltinPropType;
  readonly tiles: readonly string[];
  /**
   * `props`: it stays among the element's props, which a user tile's call site is merged onto, so
   * one written there is held to the type too. `call`: a builtin lowers it from its own call's
   * arguments, so one written on a user tile reaches nothing that renders and is data for `$el`.
   */
  readonly readFrom: "props" | "call";
};

/**
 * Every prop the spec gives a builtin of its own: the type it is held to, where there is one,
 * and the tiles it is a prop of. The ones every tile takes are {@link COMMON_PROPS}.
 */
export const BUILTIN_PROP_ROWS = [
  { props: ["disabled"], type: "Bool", tiles: INPUT_ELEMENTS, readFrom: "props" },
  {
    props: ["auto-focus"],
    type: "Bool",
    tiles: [...INPUT_ELEMENTS, "link", "details", "video"],
    readFrom: "props",
  },
  {
    props: ["readonly"],
    type: "Bool",
    tiles: ["input", "textarea", "check", "radio", "slider", "switch", "editable"],
    readFrom: "props",
  },
  { props: ["required"], type: "Bool", tiles: REQUIRABLE, readFrom: "props" },
  {
    props: ["placeholder"],
    type: "Text",
    tiles: ["input", "textarea", "select"],
    readFrom: "call",
  },
  { props: ["auto-complete"], type: "Text", tiles: [...REQUIRABLE, "slider"], readFrom: "props" },
  { props: ["loading"], type: "Bool", tiles: ["button"], readFrom: "props" },
  { props: ["multiple"], type: "Bool", tiles: ["input"], readFrom: "call" },
  // The one-way counterparts of `bind=`, read as the selection when no `bind=` is written.
  { props: ["value"], type: "Bool", tiles: ["check", "switch"], readFrom: "call" },
  { props: ["selected"], type: "Bool", tiles: ["radio"], readFrom: "call" },
  { props: ["options"], type: "Options", tiles: ["select"], readFrom: "call" },
  { props: ["value", "min", "max", "step"], type: "Float", tiles: ["slider"], readFrom: "call" },
  { props: ["auto-complete"], type: "Text", tiles: ["form"], readFrom: "props" },
  { props: ["novalidate"], type: "Bool", tiles: ["form"], readFrom: "props" },
  { props: ["level"], type: "Float", tiles: ["heading"], readFrom: "props" },
  { props: ["as"], type: "Element", tiles: DIV_CONTAINERS, readFrom: "props" },
  { props: ["external"], type: "Bool", tiles: ["link"], readFrom: "props" },
  { props: ["controls", "autoplay"], type: "Bool", tiles: ["video"], readFrom: "call" },
  { props: ["ordered"], type: "Bool", tiles: ["list"], readFrom: "call" },
  {
    props: ["open"],
    type: "Bool",
    tiles: ["modal", "drawer", "popover", "details"],
    readFrom: "call",
  },
  { props: ["value", "max"], type: "Float", tiles: ["progress"], readFrom: "call" },
  { props: ["alt"], type: "Text", tiles: ["image"], readFrom: "props" },
  {
    props: ["loading"],
    type: "Text",
    words: ["lazy", "eager"],
    tiles: ["image"],
    readFrom: "props",
  },
  { props: ["width", "height"], tiles: ["image"], readFrom: "props" },
  { props: ["src"], tiles: ["image", "video"], readFrom: "call" },
  { props: ["name"], tiles: ["icon", "radio"], readFrom: "call" },
  { props: ["group"], tiles: ["radio"], readFrom: "call" },
  { props: ["value"], tiles: ["input", "textarea", "select", "radio"], readFrom: "call" },
  { props: ["type"], tiles: ["button", "input"], readFrom: "call" },
  { props: ["accept", "min", "max", "step", "pattern"], tiles: ["input"], readFrom: "call" },
  { props: ["rows"], tiles: ["textarea"], readFrom: "call" },
  { props: ["variant"], tiles: ["button"], readFrom: "props" },
  { props: ["label"], tiles: ["check", "radio", "switch"], readFrom: "props" },
  { props: ["text"], tiles: ["button", "tooltip", "toast"], readFrom: "call" },
  // A value builtin's content. E0129 reports it where the builtin reads another one.
  {
    props: ["text"],
    tiles: ["text", "heading", "code", "markdown", "link", "label", "editable"],
    readFrom: "call",
  },
  {
    props: ["to", "prefetch"],
    tiles: ["link"],
    readFrom: "call",
  },
  {
    props: ["params", "prefetch-args"],
    type: "TextMap",
    tiles: ["link"],
    readFrom: "call",
  },
  { props: ["query"], type: "KeyedTexts", tiles: ["link"], readFrom: "call" },
  { props: ["lang"], tiles: ["code"], readFrom: "call" },
  { props: ["bold", "italic"], type: "ResponsiveBool", tiles: ["text"], readFrom: "props" },
  { props: ["for"], tiles: ["label"], readFrom: "props" },
  { props: ["legend"], tiles: ["fieldset"], readFrom: "props" },
  { props: ["field"], tiles: ["error"], readFrom: "call" },
  {
    props: ["when"],
    type: "Text",
    words: ["visited", "always"],
    tiles: ["error"],
    readFrom: "call",
  },
  { props: ["caption"], tiles: ["table"], readFrom: "props" },
  { props: ["header"], type: "Bool", tiles: ["table-cell"], readFrom: "call" },
  { props: ["colspan", "rowspan"], tiles: ["table-cell"], readFrom: "call" },
  { props: ["title"], tiles: ["page"], readFrom: "props" },
  {
    props: ["description", "og-image", "canonical"],
    type: "Text",
    tiles: ["page"],
    readFrom: "props",
  },
  { props: ["title"], tiles: ["modal", "drawer", "popover"], readFrom: "call" },
  { props: ["side"], type: "Text", words: ["left", "right"], tiles: ["drawer"], readFrom: "call" },
  {
    props: ["placement"],
    type: "Text",
    words: SIDES.flatMap((side) => [side, `${side}-end`]),
    tiles: ["popover"],
    readFrom: "call",
  },
  { props: ["placement"], type: "Text", words: SIDES, tiles: ["tooltip"], readFrom: "call" },
  {
    props: ["kind"],
    type: "Text",
    words: ["info", "success", "warn", "error"],
    tiles: ["toast"],
    readFrom: "call",
  },
  { props: ["summary"], tiles: ["details"], readFrom: "call" },
  {
    props: ["kind"],
    type: "Text",
    words: ["box", "text", "circle"],
    tiles: ["skeleton"],
    readFrom: "props",
  },
  { props: ["cols", "rows"], type: "Tracks", tiles: ["grid"], readFrom: "props" },
  {
    props: ["orientation"],
    type: "Text",
    words: ["horizontal", "vertical"],
    tiles: ["divider"],
    readFrom: "props",
  },
  {
    props: ["direction"],
    type: "Text",
    words: ["vertical", "horizontal"],
    tiles: ["scroll"],
    readFrom: "props",
  },
  { props: ["max-height"], tiles: ["scroll"], readFrom: "props" },
  { props: ["gap", "gap-x", "gap-y"], tiles: PLACES_CHILDREN, readFrom: "props" },
  { props: ["wrap"], type: "ResponsiveBool", tiles: LINES, readFrom: "props" },
  {
    props: ["align"],
    type: "ResponsiveText",
    words: ["start", "center", "end", "stretch", "baseline"],
    css: {
      property: "align-items",
      words: ["normal", "flex-start", "flex-end", "self-start", "self-end", "anchor-center"],
    },
    tiles: PLACES_CHILDREN,
    readFrom: "props",
  },
  {
    props: ["justify"],
    type: "ResponsiveText",
    words: ["start", "center", "end", "between", "around", "evenly"],
    css: {
      property: "justify-content",
      words: [
        "normal",
        "flex-start",
        "flex-end",
        "left",
        "right",
        "stretch",
        "space-between",
        "space-around",
        "space-evenly",
      ],
    },
    tiles: PLACES_CHILDREN,
    readFrom: "props",
  },
  {
    props: ["align"],
    type: "ResponsiveText",
    words: ["start", "center", "end"],
    css: { property: "text-align", words: ["left", "right", "justify"] },
    tiles: LINES_OF_TEXT,
    readFrom: "props",
  },
  // Where its layers stand, and not how the children of a flex container line up.
  {
    props: ["align"],
    type: "Text",
    words: [
      "center",
      "top",
      "bottom",
      "left",
      "right",
      "top-left",
      "top-right",
      "bottom-left",
      "bottom-right",
    ],
    tiles: ["overlay"],
    readFrom: "props",
  },
  // The states not every tile can be in. A control's `disabled` and a radio's `selected` are above.
  { props: ["focus"], tiles: [...TAKES_FOCUS], readFrom: "props" },
  { props: ["checked"], tiles: ["check", "radio", "switch"], readFrom: "props" },
] as const satisfies readonly BuiltinPropRow[];

/** A prop codegen reads off a builtin's own call. A `bind` is read as a place, not as a prop. */
export type CallProp =
  | Extract<(typeof BUILTIN_PROP_ROWS)[number], { readFrom: "call" }>["props"][number]
  | "bind"
  | "id";

type KnownProp = Omit<BuiltinPropRow, "props" | "tiles">;

const BY_TILE: ReadonlyMap<string, ReadonlyMap<string, KnownProp>> = (() => {
  const out = new Map<string, Map<string, KnownProp>>();
  for (const row of BUILTIN_PROP_ROWS) {
    for (const tile of row.tiles) {
      const props = out.get(tile) ?? new Map<string, KnownProp>();
      for (const prop of row.props) props.set(prop, row);
      out.set(tile, props);
    }
  }
  return out;
})();

// The runtime writes these on every builtin outside its own renderer, and an `aria-label` is the
// accessible name of whatever element it lands on, so each holds one type whatever a tile renders,
// nothing included. A `class` that is no Text writes no class at all, and an `aria-label` that is
// none is announced as its show. `Style` is a block of CSS declarations: a record or a `Map` keyed
// by `Text`, each value a `Text` or a number.
const TYPED_COMMON_PROPS: ReadonlyMap<string, { readonly type: BuiltinPropType } & Partial<Words>> =
  new Map<string, { readonly type: BuiltinPropType } & Partial<Words>>([
    ["class", { type: "Text" }],
    ["id", { type: "Text" }],
    ["role", { type: "Text" }],
    ["test-id", { type: "Text" }],
    ["aria-label", { type: "Text" }],
    ["style", { type: "Style" }],
    ["hidden", { type: "ResponsiveBool" }],
    ["tab-stop", { type: "Bool" }],
    ["auto-focus", { type: "Bool" }],
  ]);

/** A prop of `tiles`, or of every tile that has no row of its own for it, that takes one of `words`. */
export type WordProp = Words & { readonly prop: string; readonly tiles?: readonly string[] };

/** Every prop that takes a word of a list. The table is published in docs/spec/stdlib/props.md. */
export const WORD_PROPS: readonly WordProp[] = [
  ...[...TYPED_COMMON_PROPS].map(([prop, row]) => ({ ...row, props: [prop] })),
  ...(BUILTIN_PROP_ROWS as readonly BuiltinPropRow[]),
].flatMap(({ props, words, ...row }) =>
  words === undefined ? [] : props.map((prop) => ({ ...row, prop, words })),
);

/** The props that are CSS declarations: the ones a state's block takes as well. */
export const STYLE_PROP_NAMES = [
  "style",
  "bg",
  "color",
  "pad",
  "pad-x",
  "pad-y",
  "gap",
  "gap-x",
  "gap-y",
  "radius",
  "shadow",
  "size",
  "weight",
  "strike",
  "align",
  "justify",
  "wrap",
  "w",
  "h",
  "min-w",
  "min-h",
  "max-w",
  "max-h",
  "aspect",
] as const;

export const STYLE_PROPS: ReadonlySet<string> = new Set(STYLE_PROP_NAMES);

/** The style props that place what is in an element, which one that has nothing to place ignores. */
const PLACING_PROPS: ReadonlySet<string> = new Set([
  "gap",
  "gap-x",
  "gap-y",
  "align",
  "justify",
  "wrap",
]);

/** Whether `prop`, spelt with a `-` or a `_`, is of the tiles that place what is in them. */
export const isPlacingProp = (prop: string): boolean =>
  PLACING_PROPS.has(prop.replaceAll("_", "-"));

/** The props of some tiles that are CSS of their element, as {@link STYLE_PROP_NAMES} are of every one. */
const OWN_STYLE_PROPS = ["bold", "italic", "cols", "rows", "max-height"];

/** Whether some tile's `prop`, spelt with a `-` or a `_`, may have a value for each breakpoint. */
export function isResponsiveProp(prop: string): boolean {
  const kebab = prop.replaceAll("_", "-");
  if (kebab === "style") return false;
  return STYLE_PROPS.has(kebab) || OWN_STYLE_PROPS.includes(kebab) || kebab === "hidden";
}

/** Whether the builtin `tile` reads its `prop` as one value for each breakpoint where it is a map. */
export function followsBreakpoints(tile: string, prop: string): boolean {
  if (!isResponsiveProp(prop) || takesOneValue(tile, prop)) return false;
  // A `textarea` has `rows` too, which is an attribute of it and no style.
  return isBuiltinProp(tile, prop) && !(prop === "rows" && tile !== "grid");
}

/**
 * The props every builtin takes, whatever it renders, bar an `aria-*` or a
 * `data-*`, which are one each.
 */
export const COMMON_PROPS: ReadonlySet<string> = new Set([
  // A tile that no `tab-stop` has take the focus takes no `auto-focus`, though it is held to the type.
  ...[...TYPED_COMMON_PROPS.keys()].filter((prop) => prop !== "auto-focus"),
  ...[...STYLE_PROPS].filter((prop) => !PLACING_PROPS.has(prop)),
  "aria",
  "key",
  "hover",
  "active",
  "transition",
  "transition-duration",
  "motion",
]);

/** The props of its own the builtin `tile` takes, or those it reads off its element's props or its call. */
export function ownBuiltinProps(tile: string, readFrom?: "props" | "call"): string[] {
  return [...(BY_TILE.get(tile) ?? [])].flatMap(([prop, p]) =>
    readFrom === undefined || p.readFrom === readFrom ? [prop] : [],
  );
}

/**
 * Whether `prop` is one the builtin `tile` takes. The element's props are held with `_` for `-`, so
 * one read off them is spelt either way, bar an `aria-*`. A `bind` counts on every tile: E0243 reports it where no
 * tile takes one.
 */
export function isBuiltinProp(tile: string, prop: string): boolean {
  const own = BY_TILE.get(tile);
  const kebab = prop.replaceAll("_", "-");
  if (prop === "bind" || prop.startsWith("aria-") || isDataAttr(prop)) return true;
  if (prop === "hidden" || kebab === "tab-stop") return !SURFACES.has(tile);
  if (COMMON_PROPS.has(prop) || own?.has(prop)) return true;
  // Codegen gathers a name into the `aria` map only where it is spelt `aria-`.
  if (kebab.startsWith("aria-")) return false;
  return COMMON_PROPS.has(kebab) || own?.get(kebab)?.readFrom === "props";
}

/** The style props a builtin reads as the size of what it draws, and not as the CSS of its element. */
const DRAWN_SIZE: ReadonlyMap<string, string> = new Map([
  ["icon", "size"],
  ["spinner", "size"],
  ["skeleton", "h"],
]);

/** The style props a builtin reads by itself, as one value: only the CSS of its element follows a breakpoint. */
const OF_ONE_VALUE: ReadonlyMap<string, string> = new Map([
  ["icon", "size"],
  ["spinner", "size"],
  ["overlay", "align"],
]);

/** Whether the builtin `tile` has no reading of a breakpoint map for its `prop`. */
export const takesOneValue = (tile: string, prop: string): boolean =>
  OF_ONE_VALUE.get(tile) === prop;

/** Whether a state's block on the builtin `tile` reads `prop`, spelt with a `-` or a `_`. */
export function isStateStyleProp(tile: string, prop: string): boolean {
  const kebab = prop.replaceAll("_", "-");
  if (kebab === "bold" || kebab === "italic") return tile === "text";
  if (PLACING_PROPS.has(kebab) && !isBuiltinProp(tile, kebab)) return false;
  return STYLE_PROPS.has(kebab) && DRAWN_SIZE.get(tile) !== kebab;
}

/** The builtins `prop` is a prop of its own of. */
export function builtinsTaking(prop: string): string[] {
  return [...BY_TILE].flatMap(([tile, props]) => (props.has(prop) ? [tile] : []));
}

/**
 * What is known of `prop` where it is written on a builtin's own call, `kinds` holding that builtin,
 * or at the call site of a user tile that is merged onto each of `kinds`: the type and the words it
 * has on each, with the kinds that share them. None for a prop that is free on them all.
 */
export function knownProps(
  prop: string,
  kinds: ReadonlySet<string>,
  on: "builtin" | "user-tile",
): (Omit<KnownProp, "readFrom"> & { readonly kinds: readonly string[] })[] {
  const common = TYPED_COMMON_PROPS.get(prop);
  const known = new Map<Omit<KnownProp, "readFrom">, string[]>();
  const note = (row: Omit<KnownProp, "readFrom">, kind?: string) =>
    known.set(row, [...(known.get(row) ?? []), ...(kind === undefined ? [] : [kind])]);
  for (const kind of kinds) {
    const own = BY_TILE.get(kind)?.get(prop);
    if (own !== undefined) {
      if (on === "builtin" || own.readFrom === "props") note(own, kind);
    } else if (common !== undefined) note(common, kind);
  }
  if (kinds.size === 0 && common !== undefined) note(common);
  return [...known].map(([row, sharing]) => ({ ...row, kinds: sharing }));
}
