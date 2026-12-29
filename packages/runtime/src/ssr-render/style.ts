import { bandRules, mapDecls, tileStyle } from "../breakpoints.ts";
import {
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
    case "popover":
      return surfaceDecls(node.kind, node.open, node.side);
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

function surfaceDecls(
  kind: "modal" | "drawer" | "popover",
  open: boolean | undefined,
  side: string | undefined,
): StyleDecl[] {
  const closed = open === false;
  if (kind === "modal") {
    return [
      ["display", closed ? "none" : "flex"],
      ["position", "fixed"],
      ...COVER_PARENT,
      ["align-items", "safe center"],
      ["justify-content", "safe center"],
      ["background", "rgba(0,0,0,0.4)"],
    ];
  }
  // A drawer / popover has no `display` of its own when it is open: the renderer clears the property rather than naming a value, so the element falls back to what the stylesheet computes for it.
  const hidden: StyleDecl[] = closed ? [["display", "none"]] : [];
  if (kind === "drawer") {
    return [
      ...hidden,
      ["position", "fixed"],
      ["top", "0"],
      ["bottom", "0"],
      [side === "right" ? "right" : "left", "0"],
    ];
  }
  return hidden;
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

/** What the tiles being rendered whose style is not one at every width have rules for, by their names. */
let held: Map<string, string> | undefined;
let rules = "";

/**
 * What `render` answers, and the rules that its tiles are styled by. Outside of it there is nowhere
 * for a rule, so a tile is styled as it is below every breakpoint.
 */
export function collectingRules<T>(render: () => T): { result: T; rules: string } {
  held = new Map();
  rules = "";
  try {
    return { result: render(), rules };
  } finally {
    held = undefined;
  }
}

export function styleAttrs(node: TileNode): Record<string, string | undefined> {
  const { kind, props } = node as { kind: TileNode["kind"]; props?: TileProps };
  const drawn = baseDecls(node);
  if (held === undefined) {
    return {
      style: written([...drawn, ...tileStyleDecls(props, pickBaseValue, kind)]) || undefined,
    };
  }
  const { own, bands } = tileStyle(props, kind);
  const style = written([...drawn, ...own]) || undefined;
  if (bands.length === 0) return { style };
  const ready = mapDecls(bands, (decl) => {
    const [property, value] = decl;
    if (!isWritable(decl)) return [];
    const wins = drawn.some(([name]) => property === name || property.startsWith(`${name}-`));
    return [[property, wins ? `${value} !important` : value]];
  });
  const key = JSON.stringify(ready);
  const name = ruleName(key, held);
  if (!held.has(name)) {
    held.set(name, key);
    rules += bandRules(ready, name);
  }
  return { style, "data-kumiki-style": name };
}
