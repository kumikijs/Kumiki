import { bandRules, mapDecls, STYLED_BY, styledBy, tileStyle } from "../breakpoints.ts";
import {
  isPlaced,
  PLACED,
  pickBaseValue,
  type StyleDecl,
  type TileNode,
  type TileProps,
  tileStyleDecls,
} from "../core.ts";
import { ruleName } from "../style-rules.ts";
import { FIELDSET_RESET } from "../tiles/input/fieldset.ts";
import { VERTICAL_DIVIDER } from "../tiles-layout.ts";

const COVER_PARENT: StyleDecl[] = [
  ["top", "0"],
  ["right", "0"],
  ["bottom", "0"],
  ["left", "0"],
];

function baseDecls(node: TileNode): StyleDecl[] {
  switch (node.kind) {
    case "page":
    case "column":
    case "stack":
      return [
        ["display", "flex"],
        ["flex-direction", "column"],
      ];
    case "row":
      return [
        ["display", "flex"],
        ["flex-direction", "row"],
      ];
    case "scroll":
      return [["overflow", "auto"]];
    case "fieldset":
      return [...FIELDSET_RESET];
    case "spinner": {
      const size = node.props?.size;
      const token =
        typeof size === "string"
          ? { sm: "0.75rem", md: "1rem", lg: "1.5rem", xl: "2rem" }[size]
          : undefined;
      return token ? [["font-size", token]] : [];
    }
    case "grid":
      return [["display", "grid"]];
    case "overlay":
      return [["position", "relative"]];
    case "modal":
    case "drawer":
      // A browser shows a dialog only once it is open, which a script does.
      return [["display", "block"]];
    case "divider":
      return node.props?.orientation === "vertical" ? VERTICAL_DIVIDER : [];
    case "editable":
      return [["white-space", "pre-wrap"]];
    default:
      // A kind whose renderer paints nothing of its own. New kinds land here
      // by default, so a renderer that starts painting a base style diverges
      // silently — the SSR parity tests are what notice, for the kinds they
      // cover.
      return [];
  }
}

/** The absolutely-positioned layer an `overlay` wraps each child after the first in. */
export function overlayLayerStyle(align: string): string {
  const parts = align.split("-");
  const has = (k: string): boolean => parts.includes(k);
  const decls: StyleDecl[] = [
    ["position", "absolute"],
    ...COVER_PARENT,
    ["display", "flex"],
    ["align-items", has("top") ? "flex-start" : has("bottom") ? "flex-end" : "center"],
    ["justify-content", has("left") ? "flex-start" : has("right") ? "flex-end" : "center"],
    ["pointer-events", "none"],
  ];
  return decls.map(([k, v]) => `${k}: ${v}`).join("; ");
}

const CLOSED_BY: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" };

// A quoted string, an unquoted `url(…)`, the opening of one that is malformed, or one character.
const VALUE_PIECE =
  /"[^"]*"|'[^']*'|(?<![\w-])url\(\s*(?:[^\s"'()][^"'()]*)?\)|(?<![\w-])url\((?=\s*[^\s"'])|[\s\S]/gi;

/**
 * Whether `value`, written into a `style` attribute, stays the value of its one declaration: a
 * text the program does not control may be in it. A comment and an escape are refused with what
 * would end it, since no value needs one.
 */
function isOneValue(value: string): boolean {
  if (/\\|\/\*|[\n\r\f]/.test(value)) return false;
  const open: string[] = [];
  for (const [piece] of value.matchAll(VALUE_PIECE)) {
    if (piece.length > 1) {
      if (piece.endsWith("(")) return false;
    } else if (piece in CLOSED_BY) open.push(CLOSED_BY[piece] as string);
    else if (/[)\]}]/.test(piece)) {
      if (open.pop() !== piece) return false;
    } else if (/["']/.test(piece)) return false;
    else if (/[;!]/.test(piece) && open.length === 0) return false;
  }
  return open.length === 0;
}

const isPropertyName = (name: string): boolean => /^(--[\w-]+|-?[a-z][a-z-]*)$/i.test(name);

const isWritable = ([name, value]: StyleDecl): boolean => isPropertyName(name) && isOneValue(value);

const written = (decls: StyleDecl[]): string =>
  decls
    .filter(isWritable)
    .map(([name, value]) => `${name}: ${value}`)
    .join("; ");

/** What the elements being rendered have rules for, by their names. */
let held: Map<string, string> | undefined;
let rules = "";
let refusesAttributes = false;

/**
 * What `render` answers, and the rules that its tiles are styled by: with `inRules`, all of their
 * style, for a page that refuses a `style` attribute. Outside of it there is nowhere for a rule, so
 * a tile is styled as it is below every breakpoint.
 */
export function collectingRules<T>(
  render: () => T,
  inRules: boolean,
): { result: T; rules: string } {
  held = new Map();
  rules = "";
  refusesAttributes = inRules;
  try {
    return { result: render(), rules };
  } finally {
    held = undefined;
    refusesAttributes = false;
  }
}

/** The attribute of an element that `rulesOf` its name style, for each element of the same `key`. */
function byRules(
  key: string,
  rulesOf: (name: string) => string,
  known: Map<string, string>,
): Record<string, string> {
  const name = ruleName(key, known);
  if (!known.has(name)) {
    known.set(name, key);
    rules += rulesOf(name);
  }
  return { [STYLED_BY]: name };
}

/** The rule that has the elements marked with `name` look as the attribute `style` would. */
const ownRule = (name: string, style: string): string =>
  style && `${styledBy(name)} { ${style} }\n`;

/** The attribute by which an element has `style`. */
export const ownStyle = (style: string): Record<string, string> =>
  held && refusesAttributes ? byRules(style, (name) => ownRule(name, style), held) : { style };

/** What a closed surface is hidden by, whichever `display` the program gives it. */
const CLOSED: StyleDecl[] = [["display", "none"]];

const isClosed = (node: TileNode): boolean =>
  (node.kind === "modal" || node.kind === "drawer" || node.kind === "popover") &&
  node.open === false;

export function styleAttrs(node: TileNode): Record<string, string | undefined> {
  const { kind, props } = node as { kind: TileNode["kind"]; props?: TileProps };
  const drawn = baseDecls(node);
  const last = isClosed(node) ? CLOSED : [];
  const placed = { [PLACED]: isPlaced(props ?? {}, kind) ? "" : undefined };
  if (held === undefined) {
    return {
      ...placed,
      style:
        written([...drawn, ...tileStyleDecls(props, pickBaseValue, kind), ...last]) || undefined,
    };
  }
  const { own, bands } = tileStyle(props, kind);
  const style = written([...drawn, ...own, ...last]);
  if (bands.length === 0) return { ...placed, ...(style && ownStyle(style)) };
  const ready = mapDecls(bands, (decl) => {
    const [property, value] = decl;
    if (!isWritable(decl)) return [];
    const wins = drawn.some(([name]) => property === name || property.startsWith(`${name}-`));
    return [[property, wins ? `${value} !important` : value]];
  });
  const [inRule, inAttribute] = refusesAttributes ? [style, ""] : ["", style];
  const named = byRules(
    JSON.stringify([inRule, ready]),
    (name) => ownRule(name, inRule) + bandRules(ready, name),
    held,
  );
  return { ...placed, style: inAttribute || undefined, ...named };
}
