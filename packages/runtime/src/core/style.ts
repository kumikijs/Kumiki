import { getRenderingApp } from "./rendering.ts";
import { stateStyleSheet } from "./style-root.ts";
import {
  currentTheme,
  mapAlign,
  mapColor,
  mapJustify,
  mapRadius,
  mapShadow,
  mapSize,
  mapToken,
} from "./theme.ts";
import type { ThemeValue, TileProps } from "./types.ts";

export type StyleDecl = [property: string, value: string];

export type ResponsivePick = (raw: unknown) => string | number | undefined;

const asScalar = (v: unknown): string | number | undefined =>
  (typeof v === "string" && v !== "") || typeof v === "number" ? v : undefined;

/** The value a server can know: the base, or the literal if it is not a map. */
export const pickBaseValue: ResponsivePick = (raw) => {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return asScalar(raw);
  return asScalar((raw as Record<string, unknown>).base);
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
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return asScalar(raw);
  const m = raw as Record<string, unknown>;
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
      return asScalar(m[bp]);
    }
  }
  return asScalar(m.base);
};

export function gridTracks(
  props: TileProps | undefined,
  pick: ResponsivePick,
): { cols: string; rows: string | undefined } {
  return { cols: track(pick(props?.cols)) ?? "repeat(3, 1fr)", rows: track(pick(props?.rows)) };
}

function track(v: string | number | undefined): string | undefined {
  return typeof v === "number" ? `repeat(${v}, 1fr)` : v;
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
  if (!props) return [];
  const owned = kind === undefined ? undefined : KIND_OWNED_PROPS[kind];
  if (owned) {
    props = Object.create(
      props,
      Object.fromEntries(owned.map((name) => [name, { value: undefined }])),
    ) as TileProps;
  }
  const out: StyleDecl[] = [];
  const gap = pick(props.gap);
  if (gap !== undefined) out.push(["gap", mapToken(String(gap))]);
  const gapX = pick(props.gap_x);
  if (gapX !== undefined) out.push(["column-gap", mapToken(String(gapX))]);
  const gapY = pick(props.gap_y);
  if (gapY !== undefined) out.push(["row-gap", mapToken(String(gapY))]);
  const align = pick(props.align);
  if (align !== undefined) out.push(["align-items", mapAlign(String(align))]);
  const justify = pick(props.justify);
  if (justify !== undefined) out.push(["justify-content", mapJustify(String(justify))]);
  const pad = pick(props.pad);
  if (pad !== undefined) out.push(["padding", mapToken(String(pad))]);
  const padX = pick(props.pad_x);
  if (padX !== undefined) {
    out.push(["padding-left", mapToken(String(padX))], ["padding-right", mapToken(String(padX))]);
  }
  const padY = pick(props.pad_y);
  if (padY !== undefined) {
    out.push(["padding-top", mapToken(String(padY))], ["padding-bottom", mapToken(String(padY))]);
  }
  for (const [prop, css] of SIZING_PROPS) {
    const v = pick(props[prop]);
    if (v !== undefined) out.push([css, mapLength(v)]);
  }
  // `aspect` is a ratio, not a length: `1` means 1/1, and `1px` means nothing.
  const aspect = pick(props.aspect);
  if (aspect !== undefined) out.push(["aspect-ratio", String(aspect)]);
  if (typeof props.wrap === "boolean") out.push(["flex-wrap", props.wrap ? "wrap" : "nowrap"]);
  const bg = token(props.bg);
  if (bg !== undefined) out.push(["background", mapColor(bg)]);
  const radius = token(props.radius);
  if (radius !== undefined) out.push(["border-radius", mapRadius(radius)]);
  const shadow = token(props.shadow);
  if (shadow !== undefined) out.push(["box-shadow", mapShadow(shadow)]);
  if (props.strike) out.push(["text-decoration", "line-through"]);
  const color = token(props.color);
  if (color !== undefined) out.push(["color", mapColor(color)]);
  const size = token(props.size);
  if (size !== undefined) out.push(["font-size", mapSize(size)]);
  if (props.weight === "bold") out.push(["font-weight", "700"]);
  out.push(...styleBlockDecls(props.style));
  return out;
}

const KIND_OWNED_PROPS: Record<string, readonly string[] | undefined> = {
  spinner: ["size"],
  icon: ["size"],
  skeleton: ["h"],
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
  for (const [prop] of was) {
    if (!now.some(([p]) => p === prop)) el.style.removeProperty(prop);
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
  for (const [name] of was) {
    if (name !== "class" && !now.some(([n]) => n === name)) el.removeAttribute(name);
  }
  for (const [name, value] of now) {
    if (name !== "class") el.setAttribute(name, value);
  }
}

export function applyContainerProps(el: HTMLElement, props?: TileProps, kind?: string): void {
  if (!props) return;
  setDecls(el, propStyleDecls(props, pickForViewport, kind));
  getRenderingApp()?._motion?.applyTransition(el, props);
}

/** The states a tile's block styles it in. Where two hold at once, the later one wins. */
const STATES = ["selected", "checked", "hover", "focus", "active", "disabled"] as const;

type State = (typeof STATES)[number];

const PSEUDO: Record<State, string> = {
  selected: ":checked",
  checked: ":checked",
  hover: ":hover",
  focus: ":focus",
  active: ":active",
  disabled: ":disabled",
};

// The element of these is the `<label>` around the `<input>` that is in the state.
const WRAPS_INPUT = new Set(["check", "radio", "switch"]);

/** What a `kind`'s element matches while in `state`, or `null` when it cannot be in it now. */
function stateSelector(kind: string, state: State, props: TileProps): string | null {
  const own = PSEUDO[state];
  if (state === "hover" || state === "active") return own;
  if (WRAPS_INPUT.has(kind)) return `:has(${own})`;
  if (kind === "details") return `:has(> summary${own})`;
  // HTML has no disabled state for a contenteditable.
  if (kind === "editable" && state === "disabled") return props.disabled === true ? "*" : null;
  return own;
}

/** The names of the rule sets a sheet holds, by what they were made from. */
const RULE_SETS = new WeakMap<HTMLStyleElement, Map<string, string>>();

/**
 * Styles `el` by the blocks its tile has for each state. The tile's own style is inline, which only
 * an `!important` declaration outranks.
 */
export function applyStateStyles(
  el: HTMLElement,
  props: TileProps | undefined,
  kind: string,
): void {
  const blocks: [selector: string, decls: StyleDecl[]][] = [];
  for (const state of STATES) {
    const block = props?.[`:${state}`];
    if (props === undefined || !block || typeof block !== "object") continue;
    const selector = stateSelector(kind, state, props);
    const styled = blockProps(block);
    const decls = [...undoneDecls(styled), ...propStyleDecls(styled, pickForViewport, kind)];
    if (selector !== null && decls.length > 0) blocks.push([selector, decls]);
  }
  if (blocks.length > 0) el.dataset.kumikiState = ruleSetOf(blocks);
  else if (el.dataset.kumikiState !== undefined) delete el.dataset.kumikiState;
}

/** A block's entries under the names a tile's props have, a record's field keeping its `-`. */
const blockProps = (block: object): TileProps =>
  Object.fromEntries(
    Object.entries(block).map(([name, value]) => [name.replaceAll("-", "_"), value]),
  );

/** What a block writes to undo a prop of its tile, where the tile itself would write nothing. */
const undoneDecls = (block: TileProps): StyleDecl[] => [
  ...(block.strike === false ? ([["text-decoration", "none"]] as StyleDecl[]) : []),
  ...(block.weight === "normal" ? ([["font-weight", "400"]] as StyleDecl[]) : []),
];

// One node to a set of blocks, so that the order of the states holds inside it, whichever other
// tile is styled by some of the same blocks.
function ruleSetOf(blocks: [selector: string, decls: StyleDecl[]][]): string {
  const sheet = stateStyleSheet();
  const sets = RULE_SETS.get(sheet) ?? new Map<string, string>();
  RULE_SETS.set(sheet, sets);
  const key = JSON.stringify(blocks);
  const known = sets.get(key);
  if (known !== undefined) return known;
  // Counted on the sheet, which another copy of the runtime on the page writes to as well.
  const name = `s${sheet.childNodes.length + 1}`;
  const rules = blocks.map(
    ([selector, decls]) =>
      `[data-kumiki-state="${name}"]:where(${selector}) { ${importantCss(decls)} }\n`,
  );
  sheet.appendChild(document.createTextNode(rules.join("")));
  sets.set(key, name);
  return name;
}

/**
 * `decls` as CSS text. Written by the browser, so that no value reaches past its declaration, and
 * each on its own, since a shorthand that holds a `var()` has no text once a longhand is beside it.
 */
function importantCss(decls: StyleDecl[]): string {
  const { style } = document.createElement("i");
  const texts = decls.map(([property, value]) => {
    style.cssText = "";
    style.setProperty(property, value, "important");
    return style.cssText;
  });
  return texts.filter((text) => text !== "").join(" ");
}

export function applyTextProps(el: HTMLElement, props?: TileProps, kind?: string): void {
  if (!props) return;
  setDecls(el, propStyleDecls(props, pickForViewport, kind));
}
