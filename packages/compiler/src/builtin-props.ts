// No renderer reads a text as the value it spells: `open="false"` is a non-empty text and renders
// the modal open, `disabled="true"` leaves the button enabled, and a `List(Text)` of options renders
// an "undefined" option per entry. So the checker holds each value to its type (E0201). The table is
// published in stdlib.md.

import { INPUT_ELEMENTS } from "./builtins.ts";

/**
 * `Options` is a `select`'s option list: records with a `Text` `label` and a `value`, and maybe more.
 * `Element` is the name of one of `CONTAINER_ELEMENTS`.
 */
export type BuiltinPropType = "Bool" | "Text" | "Float" | "Options" | "Style" | "Element";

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

type BuiltinPropRow = {
  readonly props: readonly string[];
  readonly type: BuiltinPropType;
  readonly tiles: readonly string[];
  /**
   * `props`: it stays among the element's props, which a user tile's call site is merged onto, so
   * one written there is held to the type too. `call`: a builtin lowers it from its own call's
   * arguments, so one written on a user tile reaches nothing that renders and is data for `$el`.
   */
  readonly readFrom: "props" | "call";
};

const BUILTIN_PROP_ROWS: readonly BuiltinPropRow[] = [
  { props: ["disabled", "readonly"], type: "Bool", tiles: INPUT_ELEMENTS, readFrom: "props" },
  { props: ["required", "auto-focus"], type: "Bool", tiles: INPUT_ELEMENTS, readFrom: "call" },
  { props: ["placeholder"], type: "Text", tiles: INPUT_ELEMENTS, readFrom: "call" },
  { props: ["auto-complete"], type: "Text", tiles: INPUT_ELEMENTS, readFrom: "props" },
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
];

type TypedProp = Pick<BuiltinPropRow, "type" | "readFrom">;

const BY_TILE: ReadonlyMap<string, ReadonlyMap<string, TypedProp>> = (() => {
  const out = new Map<string, Map<string, TypedProp>>();
  for (const row of BUILTIN_PROP_ROWS) {
    for (const tile of row.tiles) {
      const props = out.get(tile) ?? new Map<string, TypedProp>();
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
]);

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
    typed.filter((p) => on === "builtin" || p.readFrom === "props").map((p) => p.type),
  );
}
