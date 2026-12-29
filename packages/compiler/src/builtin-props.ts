// No renderer reads a text as the value it spells: `open="false"` is a non-empty text and renders
// the modal open, `disabled="true"` leaves the button enabled, and a `List(Text)` of options renders
// an "undefined" option per entry. So the checker holds each value to its type (E0201). The table is
// published in stdlib.md.

import { INPUT_ELEMENTS } from "./builtins.ts";
import { isDataAttr } from "./data-attrs.ts";
import { TAKES_FOCUS } from "./ui-lifts.ts";

/**
 * `Options` is a `select`'s option list: records with a `Text` `label` and a `value`, and maybe more.
 * `Element` is the name of one of `CONTAINER_ELEMENTS`, and `TextMap` a `Map(Text, Text)`.
 * `ResponsiveBool` is a `Bool`, or a block that gives one for each breakpoint.
 */
export type BuiltinPropType =
  | "Bool"
  | "ResponsiveBool"
  | "Text"
  | "Float"
  | "Options"
  | "Style"
  | "Element"
  | "TextMap";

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

/** The controls that hold a value the browser can find missing. */
const REQUIRABLE = ["input", "textarea", "select", "check", "radio", "switch"];

type BuiltinPropRow = {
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
 * Every prop the spec gives a builtin of its own: the type stdlib.md holds it to, where it does,
 * and the tiles it is a prop of. The ones every tile takes are {@link COMMON_PROPS}.
 */
export const BUILTIN_PROP_ROWS = [
  { props: ["disabled", "auto-focus"], type: "Bool", tiles: INPUT_ELEMENTS, readFrom: "props" },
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
  { props: ["alt", "loading"], type: "Text", tiles: ["image"], readFrom: "props" },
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
    props: ["params", "query", "prefetch-args"],
    type: "TextMap",
    tiles: ["link"],
    readFrom: "call",
  },
  { props: ["lang"], tiles: ["code"], readFrom: "call" },
  { props: ["bold", "italic"], type: "ResponsiveBool", tiles: ["text"], readFrom: "props" },
  { props: ["for"], tiles: ["label"], readFrom: "props" },
  { props: ["legend"], tiles: ["fieldset"], readFrom: "props" },
  { props: ["field"], tiles: ["error"], readFrom: "call" },
  { props: ["colspan", "rowspan"], tiles: ["table-cell"], readFrom: "call" },
  { props: ["title"], tiles: ["page"], readFrom: "props" },
  { props: ["title"], tiles: ["modal", "drawer", "popover"], readFrom: "call" },
  { props: ["side"], tiles: ["drawer"], readFrom: "call" },
  { props: ["placement"], tiles: ["tooltip", "popover"], readFrom: "call" },
  { props: ["kind"], tiles: ["toast"], readFrom: "call" },
  { props: ["summary"], tiles: ["details"], readFrom: "call" },
  { props: ["kind"], tiles: ["skeleton"], readFrom: "props" },
  { props: ["cols", "rows"], tiles: ["grid"], readFrom: "props" },
  { props: ["orientation"], tiles: ["divider"], readFrom: "props" },
  { props: ["direction", "max-height"], tiles: ["scroll"], readFrom: "props" },
  // The states not every tile can be in. A control's `disabled` and a radio's `selected` are above.
  { props: ["focus"], tiles: [...TAKES_FOCUS], readFrom: "props" },
  { props: ["checked"], tiles: ["check", "radio", "switch"], readFrom: "props" },
] as const satisfies readonly BuiltinPropRow[];

/** A prop codegen reads off a builtin's own call. A `bind` is read as a place, not as a prop. */
export type CallProp =
  | Extract<(typeof BUILTIN_PROP_ROWS)[number], { readFrom: "call" }>["props"][number]
  | "bind"
  | "id";

type KnownProp = Pick<BuiltinPropRow, "type" | "readFrom">;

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
const COMMON_PROP_TYPES: ReadonlyMap<string, BuiltinPropType> = new Map([
  ["class", "Text"],
  ["id", "Text"],
  ["role", "Text"],
  ["test-id", "Text"],
  ["aria-label", "Text"],
  ["style", "Style"],
  ["hidden", "ResponsiveBool"],
]);

/** The props that are CSS declarations: the ones a state's block takes as well (style.md). */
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

/** The props of some tiles that are CSS of their element, as {@link STYLE_PROP_NAMES} are of every one. */
const OWN_STYLE_PROPS = ["bold", "italic", "cols", "rows", "max-height"];

/** Whether a tile's `prop`, spelt with a `-` or a `_`, may have a value for each breakpoint. */
export function isResponsiveProp(prop: string): boolean {
  const kebab = prop.replaceAll("_", "-");
  if (kebab === "style") return false;
  return STYLE_PROPS.has(kebab) || OWN_STYLE_PROPS.includes(kebab) || kebab === "hidden";
}

/** The tiles that `open=` shows and hides, and `hidden` does not. */
const OPENED = new Set(["modal", "drawer", "popover"]);

/**
 * The props every builtin takes, whatever it renders (stdlib.md, style.md), bar an `aria-*` or a
 * `data-*`, which are one each.
 */
export const COMMON_PROPS: ReadonlySet<string> = new Set([
  ...COMMON_PROP_TYPES.keys(),
  ...STYLE_PROPS,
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
  if (prop === "bind" || prop.startsWith("aria-") || isDataAttr(prop)) return true;
  if (prop === "hidden") return !OPENED.has(tile);
  if (COMMON_PROPS.has(prop) || own?.has(prop)) return true;
  const kebab = prop.replaceAll("_", "-");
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
  return STYLE_PROPS.has(kebab) && DRAWN_SIZE.get(tile) !== kebab;
}

/** The builtins `prop` is a prop of its own of. */
export function builtinsTaking(prop: string): string[] {
  return [...BY_TILE].flatMap(([tile, props]) => (props.has(prop) ? [tile] : []));
}

/**
 * The types `prop` has where it is written on a builtin's own call, `kinds` holding that builtin,
 * or at the call site of a user tile that is merged onto each of `kinds`. None for a prop left
 * untyped on them all.
 */
export function builtinPropTypes(
  prop: string,
  kinds: ReadonlySet<string>,
  on: "builtin" | "user-tile",
): ReadonlySet<BuiltinPropType> {
  const common = COMMON_PROP_TYPES.get(prop);
  if (common !== undefined) return new Set([common]);
  const typed = [...kinds].flatMap((kind) => BY_TILE.get(kind)?.get(prop) ?? []);
  return new Set(
    typed.flatMap((p) =>
      p.type !== undefined && (on === "builtin" || p.readFrom === "props") ? [p.type] : [],
    ),
  );
}
