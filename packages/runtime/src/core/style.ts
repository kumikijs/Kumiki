import {
  currentTheme,
  mapAlign,
  mapColor,
  mapJustify,
  mapRadius,
  mapShadow,
  mapSize,
  mapToken,
  mapWeight,
} from "./theme.ts";
import type { ThemeValue, TileProps } from "./types.ts";

export type StyleDecl = [property: string, value: string];

/** The value of a style prop for one width: the entry of its map for that, or itself if it is no map. */
export type ResponsivePick = (raw: unknown) => unknown;

const asMap = (raw: unknown): Record<string, unknown> | undefined =>
  raw === null || typeof raw !== "object" || Array.isArray(raw)
    ? undefined
    : (raw as Record<string, unknown>);

const asScalar = (v: unknown): string | number | undefined =>
  (typeof v === "string" && v !== "") || typeof v === "number" ? v : undefined;

/** The value a server can know: the base, or the literal if it is not a map. */
export const pickBaseValue: ResponsivePick = (raw) => {
  const map = asMap(raw);
  return map ? map.base : raw;
};

/** The breakpoints a theme that declares none of its own gets. */
const DEFAULT_BREAKPOINTS: Record<string, ThemeValue> = {
  sm: "640px",
  md: "768px",
  lg: "1024px",
  xl: "1280px",
};

function breakpointWidth(w: ThemeValue): [string, number] | undefined {
  if (typeof w === "object") return undefined;
  const m = /^(\d+(?:\.\d+)?|\.\d+)(px|rem|em)?$/.exec(String(w).trim());
  if (!m) return undefined;
  const n = Number(m[1]);
  return m[2] ? [`${m[1]}${m[2]}`, m[2] === "px" ? n : n * 16] : [`${n}px`, n];
}

export const pickForViewport: ResponsivePick = (raw) => {
  const m = asMap(raw);
  if (!m) return raw;
  const declared = currentTheme()?.breakpoints;
  const bps = {
    ...DEFAULT_BREAKPOINTS,
    ...(declared && typeof declared === "object" ? declared : {}),
  };
  const widest: [string, string, number][] = [];
  for (const [k, w] of Object.entries(bps)) {
    const width = breakpointWidth(w);
    if (width) widest.push([k, ...width]);
  }
  widest.sort((a, b) => b[2] - a[2]);
  for (const [bp, w] of widest) {
    if (m[bp] !== undefined && window.matchMedia(`(min-width: ${w})`).matches) {
      return m[bp];
    }
  }
  return m.base;
};

export function gridTracks(
  props: TileProps | undefined,
  pick: ResponsivePick,
): { cols: string; rows: string | undefined } {
  return { cols: track(pick(props?.cols)) ?? "repeat(3, 1fr)", rows: track(pick(props?.rows)) };
}

function track(raw: unknown): string | undefined {
  const v = asScalar(raw);
  return typeof v === "number" ? `repeat(${v}, 1fr)` : v;
}

function scrollDecls(props: TileProps, pick: ResponsivePick): StyleDecl[] {
  const { direction } = props;
  const overflow =
    direction === "vertical" ? "hidden auto" : direction === "horizontal" ? "auto hidden" : "auto";
  const maxHeight = asScalar(pick(props.max_height));
  return [
    ["overflow", overflow],
    ...(maxHeight === undefined ? [] : [["max-height", mapLength(maxHeight)] as StyleDecl]),
  ];
}

/** What a `skeleton` paints before the props a tile writes over it. */
function skeletonDecls(props: TileProps, pick: ResponsivePick): StyleDecl[] {
  const h = asScalar(pick(props.h));
  const height = h === undefined ? undefined : mapLength(h);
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

function styleBlockDecls(raw: unknown): StyleDecl[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const out: StyleDecl[] = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    out.push([key, typeof value === "number" ? `${value}px` : String(value)]);
  }
  return out;
}

export function propStyleDecls(
  props: TileProps | undefined,
  pick: ResponsivePick,
  kind?: string,
): StyleDecl[] {
  if (!props) return kind === "skeleton" ? skeletonDecls({}, pick) : [];
  const owned = kind === undefined ? undefined : KIND_OWNED_PROPS[kind];
  if (owned) {
    props = Object.create(
      props,
      Object.fromEntries(owned.map((name) => [name, { value: undefined }])),
    ) as TileProps;
  }
  const scalar = (raw: unknown) => asScalar(pick(raw));
  const text = (raw: unknown) => token(pick(raw));
  const out: StyleDecl[] = kind === "skeleton" ? skeletonDecls(props, pick) : [];
  const gap = scalar(props.gap);
  if (gap !== undefined) out.push(["gap", mapToken(String(gap))]);
  const gapX = scalar(props.gap_x);
  if (gapX !== undefined) out.push(["column-gap", mapToken(String(gapX))]);
  const gapY = scalar(props.gap_y);
  if (gapY !== undefined) out.push(["row-gap", mapToken(String(gapY))]);
  const align = scalar(props.align);
  if (align !== undefined) out.push(["align-items", mapAlign(String(align))]);
  const justify = scalar(props.justify);
  if (justify !== undefined) out.push(["justify-content", mapJustify(String(justify))]);
  const pad = scalar(props.pad);
  if (pad !== undefined) out.push(["padding", mapToken(String(pad))]);
  const padX = scalar(props.pad_x);
  if (padX !== undefined) {
    out.push(["padding-left", mapToken(String(padX))], ["padding-right", mapToken(String(padX))]);
  }
  const padY = scalar(props.pad_y);
  if (padY !== undefined) {
    out.push(["padding-top", mapToken(String(padY))], ["padding-bottom", mapToken(String(padY))]);
  }
  for (const [prop, css] of SIZING_PROPS) {
    const v = scalar(props[prop]);
    if (v !== undefined) out.push([css, mapLength(v)]);
  }
  if (kind === "scroll") out.push(...scrollDecls(props, pick));
  // `aspect` is a ratio, not a length: `1` means 1/1, and `1px` means nothing.
  const aspect = scalar(props.aspect);
  if (aspect !== undefined) out.push(["aspect-ratio", String(aspect)]);
  const wrap = pick(props.wrap);
  if (typeof wrap === "boolean") out.push(["flex-wrap", wrap ? "wrap" : "nowrap"]);
  const bg = text(props.bg);
  if (bg !== undefined) out.push(["background", mapColor(bg)]);
  const radius = text(props.radius);
  if (radius !== undefined) out.push(["border-radius", mapRadius(radius)]);
  const shadow = text(props.shadow);
  if (shadow !== undefined) out.push(["box-shadow", mapShadow(shadow)]);
  if (pick(props.strike)) out.push(["text-decoration", "line-through"]);
  const color = text(props.color);
  if (color !== undefined) out.push(["color", mapColor(color)]);
  const size = text(props.size);
  if (size !== undefined) out.push(["font-size", mapSize(size)]);
  const emphasis = kind === "text" ? props : undefined;
  const weight = scalar(props.weight) ?? (pick(emphasis?.bold) === true ? "bold" : undefined);
  if (weight !== undefined) out.push(["font-weight", mapWeight(String(weight))]);
  if (pick(emphasis?.italic) === true) out.push(["font-style", "italic"]);
  out.push(...styleBlockDecls(props.style));
  return out;
}

const KIND_OWNED_PROPS: Record<string, readonly string[] | undefined> = {
  spinner: ["size"],
  icon: ["size"],
};

/** A token name a tile wrote, or `undefined` when it wrote none. */
export const token = (v: unknown): string | undefined =>
  typeof v === "string" && v !== "" ? v : undefined;

const SIZING_PROPS: ReadonlyArray<readonly [prop: string, css: string]> = [
  ["w", "width"],
  ["h", "height"],
  ["min_w", "min-width"],
  ["min_h", "min-height"],
  ["max_w", "max-width"],
  ["max_h", "max-height"],
];

function mapLength(v: string | number): string {
  if (typeof v === "number") return `${v}px`;
  return v === "full" ? "100%" : v;
}

export function setDecls(el: HTMLElement, decls: StyleDecl[]): void {
  for (const [k, v] of decls) el.style.setProperty(k, v);
}

export function patchPropStyle(
  el: HTMLElement,
  before: TileProps | undefined,
  after: TileProps | undefined,
  kind?: string,
): void {
  const was = propStyleDecls(before, pickForViewport, kind);
  const now = propStyleDecls(after, pickForViewport, kind);
  // CSS ignores a value it cannot read, which would leave the one before it on the element.
  for (const [prop, value] of was) {
    if (!now.some(([p, v]) => p === prop && v === value)) el.style.removeProperty(prop);
  }
  setDecls(el, now);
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
const CONTROL_IN = new WeakMap<HTMLElement, HTMLElement>();

export function wrapControl(wrap: HTMLElement, control: HTMLElement): void {
  CONTROL_IN.set(wrap, control);
  wrap.prepend(control);
}

export function applyCommonProps(el: HTMLElement, props?: TileProps): void {
  patchCommonProps(el, undefined, props);
}

export function patchCommonProps(
  el: HTMLElement,
  before: TileProps | undefined,
  after: TileProps | undefined,
): void {
  const was = commonAttrDecls(before);
  const now = commonAttrDecls(after);
  const wasClasses = classTokensOf(was);
  const nowClasses = classTokensOf(now);
  for (const token of wasClasses) {
    if (!nowClasses.includes(token)) el.classList.remove(token);
  }
  for (const token of nowClasses) el.classList.add(token);
  const named = CONTROL_IN.get(el) ?? el;
  for (const [name] of was) {
    if (name !== "class" && !now.some(([n]) => n === name)) named.removeAttribute(name);
  }
  for (const [name, value] of now) {
    if (name !== "class") named.setAttribute(name, value);
  }
}

export function applyContainerProps(el: HTMLElement, props?: TileProps, kind?: string): void {
  if (!props) return;
  setDecls(el, propStyleDecls(props, pickForViewport, kind));
}

export function applyTextProps(el: HTMLElement, props?: TileProps, kind?: string): void {
  if (!props) return;
  setDecls(el, propStyleDecls(props, pickForViewport, kind));
}
