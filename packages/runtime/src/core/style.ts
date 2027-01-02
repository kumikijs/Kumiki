import { pageState } from "./page-state.ts";
import { getRenderingApp } from "./rendering.ts";
import {
  currentTheme,
  isSolid,
  mapAlign,
  mapColor,
  mapJustify,
  mapRadius,
  mapShadow,
  mapSize,
  mapToken,
  mapWeight,
} from "./theme.ts";
import type { Theme, TileProps } from "./types.ts";

export type StyleDecl = [property: string, value: string];

/** The value of a style prop for one width: the entry of its map for that, or itself if it is no map. */
export type ResponsivePick = (raw: unknown) => unknown;

export const mapOf = (raw: unknown): Record<string, unknown> | undefined =>
  raw === null || typeof raw !== "object" || Array.isArray(raw)
    ? undefined
    : (raw as Record<string, unknown>);

const asScalar = (v: unknown): string | number | undefined =>
  (typeof v === "string" && v !== "") || typeof v === "number" ? v : undefined;

/** The value below every breakpoint. */
export const pickBaseValue: ResponsivePick = (raw) => {
  const map = mapOf(raw);
  return map ? map.base : raw;
};

const share = (n: number): string => `${n}fr`;
/** A share of the width, which what is wider inside does not widen. */
const column = (n: number): string => `minmax(0, ${share(n)})`;

function gridDecls(props: TileProps, pick: ResponsivePick): StyleDecl[] {
  const rows = tracks(pick(props.rows), share);
  return [
    ["grid-template-columns", tracks(pick(props.cols), column) ?? `repeat(3, ${column(1)})`],
    ...(rows === undefined ? [] : [["grid-template-rows", rows] as StyleDecl]),
  ];
}

function tracks(raw: unknown, sharing: (n: number) => string): string | undefined {
  const list = (Array.isArray(raw) ? raw : [raw]).map(asScalar).filter((v) => v !== undefined);
  const [only] = list;
  if (only === undefined) return undefined;
  if (!Array.isArray(raw) && typeof only === "number") return `repeat(${only}, ${sharing(1)})`;
  return list.map((v) => (typeof v === "number" ? sharing(v) : v)).join(" ");
}

function scrollDecls(props: TileProps, pick: ResponsivePick): StyleDecl[] {
  const { direction } = props;
  const overflow =
    direction === "vertical" ? "hidden auto" : direction === "horizontal" ? "auto hidden" : "auto";
  const maxHeight = asScalar(pick(props.max_height));
  return [
    ["overflow", overflow],
    ...(maxHeight === undefined ? [] : [["max-height", lengthOf(maxHeight, mapFull)] as StyleDecl]),
  ];
}

function skeletonDecls(props: TileProps, pick: ResponsivePick): StyleDecl[] {
  const h = asScalar(pick(props.h));
  const height = h === undefined ? undefined : lengthOf(h, mapFull);
  if (props.kind === "text") {
    return [
      ["border-radius", "4px"],
      ["height", height ?? "1em"],
    ];
  }
  if (props.kind === "circle") {
    const across = height ?? "40px";
    return [
      ["border-radius", "50%"],
      ["width", across],
      ["height", across],
      ["flex", "none"],
    ];
  }
  return [
    ["border-radius", "8px"],
    height === undefined ? ["min-height", "60px"] : ["height", height],
  ];
}

/** The properties that take a number as it is. To any other a number is a length, in px. */
const BARE =
  /^(--.*|animation-iteration-count|aspect-ratio|border-image-(outset|slice|width)|column(s|-count)|((fill|flood|stop|stroke)-)?opacity|flex(-grow|-shrink)?|font-(size-adjust|weight)|grid-(area|(column|row)(-end|-start)?)|initial-letter|(-webkit-)?line-clamp|line-height|order|orphans|scale|shape-image-threshold|stroke-miterlimit|tab-size|widows|z-index|zoom)$/;

function styleBlockDecls(raw: unknown): StyleDecl[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const out: StyleDecl[] = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    const css = typeof value === "number" && !BARE.test(key) ? `${value}px` : String(value);
    out.push([key, css]);
    if (key === "pointer-events") out.push([WRITTEN_POINTER_EVENTS, css]);
  }
  return out;
}

const WRITTEN_POINTER_EVENTS = "--kumiki-pointer-events";

/**
 * The `pointer-events` of an element whose parent has them off for itself alone: what the tiles
 * around it are written with, which a custom property hands down past that parent.
 */
export const POINTER_EVENTS: string = `var(${WRITTEN_POINTER_EVENTS}, auto)`;

/** What a `kind` paints by its own props, before the ones every tile has. */
const OWN_DECLS: Record<
  string,
  ((props: TileProps, pick: ResponsivePick) => StyleDecl[]) | undefined
> = { grid: gridDecls, skeleton: skeletonDecls };

/** The style of a tile's element, at the width that `pick` reads its props for. */
export function tileStyleDecls(
  props: TileProps = {},
  pick: ResponsivePick,
  kind = "",
): StyleDecl[] {
  return [...(OWN_DECLS[kind]?.(props, pick) ?? []), ...propStyleDecls(props, pick, kind)];
}

/** The style that a tile's props, or those of a state's block, give its element. */
export function propStyleDecls(props: TileProps, pick: ResponsivePick, kind?: string): StyleDecl[] {
  const owned = kind === undefined ? undefined : KIND_OWNED_PROPS[kind];
  if (owned) {
    props = Object.create(
      props,
      Object.fromEntries(owned.map((name) => [name, { value: undefined }])),
    ) as TileProps;
  }
  const scalar = (raw: unknown) => asScalar(pick(raw));
  const text = (raw: unknown) => token(pick(raw));
  const out = lengthDecls(LENGTH_PROPS, props, pick);
  out.push(...placingDecls(props, pick, kind));
  if (kind === "scroll") out.push(...scrollDecls(props, pick));
  // `aspect` is a ratio, not a length: `1` means 1/1, and `1px` means nothing.
  const aspect = scalar(props.aspect);
  if (aspect !== undefined) out.push(["aspect-ratio", String(aspect)]);
  const bg = text(props.bg);
  if (bg !== undefined) {
    const css = mapColor(bg);
    out.push(["background", css]);
    if (kind === "button") out.push(["--kumiki-on-bg", textOn(css)]);
  }
  const shadow = text(props.shadow);
  if (shadow !== undefined) out.push(["box-shadow", mapShadow(shadow)]);
  if (pick(props.strike)) out.push(["text-decoration", "line-through"]);
  const color = text(props.color);
  if (color !== undefined) out.push(["color", mapColor(color)]);
  const emphasis = kind === "text" ? props : undefined;
  const weight = scalar(props.weight) ?? (pick(emphasis?.bold) === true ? "bold" : undefined);
  if (weight !== undefined) out.push(["font-weight", mapWeight(String(weight))]);
  if (pick(emphasis?.italic) === true) out.push(["font-style", "italic"]);
  out.push(...styleBlockDecls(props.style));
  // Ahead of the rest, for the tile's own `style` to replace it.
  if (out.some(([, value]) => KEEPS_WORDS.test(value)))
    out.unshift(["overflow-wrap", "break-word"]);
  return out;
}

/** The values by which the words stay whole: of what stands side by side, or is as narrow as they are. */
const KEEPS_WORDS = /^(min-content|(inline-)?(flex|grid))$/;

/** The tiles that stand their children in a line, and an element that is no tile. */
const LINES = /^(page|column|stack|row)?$/;

/** The tiles that do so once a prop places the children. */
const LINES_ONCE_PLACED = /^(box|card|panel|region|form|fieldset|list)$/;

const PLACING = ["gap", "gap_x", "gap_y", "align", "justify"];

/**
 * Whether the children of a `kind` stand in a column because of a prop, unless the tile's own style
 * says how it lays them out.
 */
export const isPlaced = (props: TileProps, kind: string): boolean =>
  LINES_ONCE_PLACED.test(kind) &&
  PLACING.some((name) => props[name] !== undefined) &&
  mapOf(props.style)?.display === undefined;

const ON_A_LINE_OF_ITS_OWN: StyleDecl[] = [["display", "block"]];

/** The tiles whose text `align` aligns, and what gives each a width to align it in. */
const LINES_OF_TEXT: Record<string, StyleDecl[] | undefined> = {
  text: ON_A_LINE_OF_ITS_OWN,
  label: ON_A_LINE_OF_ITS_OWN,
  link: ON_A_LINE_OF_ITS_OWN,
  heading: [],
  markdown: [],
  "table-cell": [],
};

/**
 * What the props write that place the children of a `kind`, or the text in it. An element of no kind
 * is a host's own, which lays them out as it likes.
 */
function placingDecls(props: TileProps, pick: ResponsivePick, kind = ""): StyleDecl[] {
  const ofText = LINES_OF_TEXT[kind];
  const isLine = LINES.test(kind);
  if (!ofText && !isLine && !LINES_ONCE_PLACED.test(kind) && kind !== "grid") return [];
  const align = asScalar(pick(props.align));
  if (ofText) return align === undefined ? [] : [...ofText, ["text-align", String(align)]];
  const out = lengthDecls(GAP_PROPS, props, pick);
  if (align !== undefined) out.push(["align-items", mapAlign(String(align))]);
  const justify = asScalar(pick(props.justify));
  if (justify !== undefined) out.push(["justify-content", mapJustify(String(justify))]);
  const wrap = isLine ? pick(props.wrap) : undefined;
  if (typeof wrap === "boolean") out.push(["flex-wrap", wrap ? "wrap" : "nowrap"]);
  return out;
}

/** Black or white, whichever reads better on `background`, unless something shows through that. */
const textOn = (background: string): string =>
  isSolid(background) && !background.includes("var(")
    ? `lch(from ${background} calc((49.4 - l) * 1e6) 0 0)`
    : "initial";

const KIND_OWNED_PROPS: Record<string, readonly string[] | undefined> = {
  spinner: ["size"],
  icon: ["size"],
};

/** A token name a tile wrote, or `undefined` when it wrote none. */
export const token = (v: unknown): string | undefined =>
  typeof v === "string" && v !== "" ? v : undefined;

/** A prop that is a length: what its words name, and the CSS it is written as. */
type LengthProp = readonly [prop: string, named: (word: string) => string, ...css: string[]];

const mapFull = (word: string): string => (word === "full" ? "100%" : word);

const GAP_PROPS: readonly LengthProp[] = [
  ["gap", mapToken, "gap"],
  ["gap_x", mapToken, "column-gap"],
  ["gap_y", mapToken, "row-gap"],
];

const LENGTH_PROPS: readonly LengthProp[] = [
  ["pad", mapToken, "padding"],
  ["pad_x", mapToken, "padding-left", "padding-right"],
  ["pad_y", mapToken, "padding-top", "padding-bottom"],
  ["w", mapFull, "width"],
  ["h", mapFull, "height"],
  ["min_w", mapFull, "min-width"],
  ["min_h", mapFull, "min-height"],
  ["max_w", mapFull, "max-width"],
  ["max_h", mapFull, "max-height"],
  ["radius", mapRadius, "border-radius"],
  ["size", mapSize, "font-size"],
];

const lengthDecls = (
  of: readonly LengthProp[],
  props: TileProps,
  pick: ResponsivePick,
): StyleDecl[] =>
  of.flatMap(([prop, named, ...css]) => {
    const v = asScalar(pick(props[prop]));
    return v === undefined ? [] : css.map((name): StyleDecl => [name, lengthOf(v, named)]);
  });

const lengthOf = (v: string | number, named: (word: string) => string): string =>
  typeof v === "number" ? `${v}px` : named(v);

/** The props and the theme that an element was last styled by, and what they wrote in its style. */
const WRITTEN = new WeakMap<
  HTMLElement,
  {
    readonly props: TileProps | undefined;
    readonly theme: Theme | null;
    readonly decls: readonly StyleDecl[];
  }
>();

/** Marks a tile whose children a prop places, which a rule of the page may still lay out. */
export const PLACED = "data-kumiki-placed";

/** Styles `el` by its tile's `props`, and by nothing that they wrote there before. */
export function writeTileStyle(el: HTMLElement, props: TileProps | undefined, kind = ""): void {
  el.toggleAttribute(PLACED, isPlaced(props ?? {}, kind));
  const was = WRITTEN.get(el)?.decls ?? [];
  const decls =
    getRenderingApp()?._breakpoints?.apply(el, props, kind, was) ??
    tileStyleDecls(props, pickBaseValue, kind);
  // CSS ignores a value it cannot read, which would leave the one before it on the element.
  for (const [prop, value] of was) {
    if (!decls.some(([p, v]) => p === prop && v === value)) el.style.removeProperty(prop);
  }
  for (const [prop, value] of decls) el.style.setProperty(prop, value);
  WRITTEN.set(el, { props, theme: currentTheme(), decls });
}

/** Styles `el` by its tile's `props`, unless its renderer has done it. */
export function ensureTileStyle(el: HTMLElement, props: TileProps | undefined, kind: string): void {
  const written = WRITTEN.get(el);
  if (!written || written.props !== props || written.theme !== currentTheme())
    writeTileStyle(el, props, kind);
}

/** An attribute a tile's props ask for. */
export type AttrDecl = [name: string, value: string];

export function commonAttrDecls(props?: TileProps): AttrDecl[] {
  if (!props) return [];
  const out: AttrDecl[] = [];
  if (typeof props.class === "string" && props.class.trim() !== "")
    out.push(["class", props.class]);

  if (attrValue(props.id) !== undefined) out.push(["id", String(props.id)]);
  if (attrValue(props.test_id) !== undefined) out.push(["data-kumiki-test", String(props.test_id)]);
  if (attrValue(props.role) !== undefined) out.push(["role", String(props.role)]);
  if (typeof props.tab_stop === "boolean") out.push(["tabindex", props.tab_stop ? "0" : "-1"]);
  for (const [key, value] of attrEntries(props.aria)) {
    out.push([key.startsWith("aria-") ? key : `aria-${key}`, value]);
  }
  out.push(...attrEntries(props["data-*"]).filter(([name]) => name.startsWith("data-")));
  return out;
}

// Of a map, or nothing: a `Text` would spread into one attribute per character.
function attrEntries(map: unknown): AttrDecl[] {
  if (map === null || typeof map !== "object" || Array.isArray(map)) return [];
  return Object.entries(map).flatMap(([key, value]): AttrDecl[] =>
    value === undefined || value === null || !/^[a-zA-Z][\w-]*$/.test(key)
      ? []
      : [[key, String(value)]],
  );
}

/** A prop that becomes an attribute, or `undefined` when the tile did not say. */
export function attrValue(v: unknown): string | number | undefined {
  if (typeof v === "number") return v;
  return typeof v === "string" && v !== "" ? v : undefined;
}

/** The class tokens a decl list asks for, in order. */
function classTokensOf(decls: AttrDecl[]): string[] {
  const decl = decls.find(([name]) => name === "class");
  return decl ? decl[1].split(/\s+/).filter((t) => t !== "") : [];
}

/** The control in the element of a tile that wraps one: it is what the tile's `id`, `role` and names are of. */
const CONTROL_IN = pageState("controlIn", () => new WeakMap<HTMLElement, HTMLElement>());

export function wrapControl(wrap: HTMLElement, control: HTMLElement): void {
  CONTROL_IN.set(wrap, control);
  wrap.prepend(control);
}

export function applyCommonProps(el: HTMLElement, props?: TileProps): void {
  patchCommonProps(el, undefined, props);
}

/** The element in that of a tile, or that one itself, which the attribute `name` of the tile is of. */
function ownerOf(el: HTMLElement, name: string): Element {
  const isOfSummary = name === "tabindex" && el.localName === "details";
  return (isOfSummary && el.firstElementChild) || (CONTROL_IN.get(el) ?? el);
}

/**
 * Takes away the attributes that `before` asked for and `after` does not, ahead of the patcher of the
 * tile, which may have a value of its own for one.
 */
export function dropCommonProps(
  el: HTMLElement,
  before: TileProps | undefined,
  after: TileProps | undefined,
): void {
  const now = commonAttrDecls(after).map(([name]) => name);
  for (const [name] of commonAttrDecls(before)) {
    if (name !== "class" && !now.includes(name)) ownerOf(el, name).removeAttribute(name);
  }
}

export function patchCommonProps(
  el: HTMLElement,
  before: TileProps | undefined,
  after: TileProps | undefined,
): void {
  const now = commonAttrDecls(after);
  const wasClasses = classTokensOf(commonAttrDecls(before));
  const nowClasses = classTokensOf(now);
  for (const token of wasClasses) {
    if (!nowClasses.includes(token)) el.classList.remove(token);
  }
  for (const token of nowClasses) el.classList.add(token);
  for (const [name, value] of now) {
    if (name !== "class") ownerOf(el, name).setAttribute(name, value);
  }
  ownerOf(el, "tabindex").toggleAttribute("autofocus", after?.auto_focus === true);
}

export function applyContainerProps(el: HTMLElement, props?: TileProps, kind?: string): void {
  if (props) writeTileStyle(el, props, kind);
}

export { applyContainerProps as applyTextProps };
