// No renderer reads a text as the value it spells: `open="false"` is a non-empty text and renders
// the modal open, `disabled="true"` leaves the button enabled, and a `List(Text)` of options renders
// an "undefined" option per entry. So the checker holds each value to its type (E0201). The table is
// published in stdlib.md.

import { INPUT_ELEMENTS } from "./builtins.ts";

/** `Options` is a `select`'s option list: records with a `Text` `label` and a `value`, and maybe more. */
export type BuiltinPropType = "Bool" | "Text" | "Float" | "Options" | "Style";

type BuiltinPropRow = {
  readonly props: readonly string[];
  readonly type: BuiltinPropType;
  readonly tiles: readonly string[];
};

const BUILTIN_PROP_ROWS: readonly BuiltinPropRow[] = [
  {
    props: ["disabled", "readonly", "required", "auto-focus"],
    type: "Bool",
    tiles: INPUT_ELEMENTS,
  },
  { props: ["placeholder", "auto-complete"], type: "Text", tiles: INPUT_ELEMENTS },
  { props: ["loading"], type: "Bool", tiles: ["button"] },
  { props: ["multiple"], type: "Bool", tiles: ["input"] },
  // The one-way counterparts of `bind=`, read as the selection when no `bind=` is written.
  { props: ["value"], type: "Bool", tiles: ["check", "switch"] },
  { props: ["selected"], type: "Bool", tiles: ["radio"] },
  { props: ["options"], type: "Options", tiles: ["select"] },
  { props: ["value", "min", "max", "step"], type: "Float", tiles: ["slider"] },
  { props: ["auto-complete"], type: "Text", tiles: ["form"] },
  { props: ["novalidate"], type: "Bool", tiles: ["form"] },
  { props: ["level"], type: "Float", tiles: ["heading"] },
  { props: ["external"], type: "Bool", tiles: ["link"] },
  { props: ["controls", "autoplay"], type: "Bool", tiles: ["video"] },
  { props: ["ordered"], type: "Bool", tiles: ["list"] },
  { props: ["open"], type: "Bool", tiles: ["modal", "drawer", "popover", "details"] },
  { props: ["value", "max"], type: "Float", tiles: ["progress"] },
  { props: ["alt"], type: "Text", tiles: ["image"] },
];

const BY_TILE: ReadonlyMap<string, ReadonlyMap<string, BuiltinPropType>> = (() => {
  const out = new Map<string, Map<string, BuiltinPropType>>();
  for (const row of BUILTIN_PROP_ROWS) {
    for (const tile of row.tiles) {
      const props = out.get(tile) ?? new Map<string, BuiltinPropType>();
      for (const prop of row.props) props.set(prop, row.type);
      out.set(tile, props);
    }
  }
  return out;
})();

// The runtime writes these on every builtin outside its own renderer, so each holds one type
// whatever the kind. A `class` that is no Text writes no class at all. `Style` is a block of CSS
// declarations: a record or a `Map` keyed by `Text`, each value a `Text` or a number.
const COMMON_PROP_TYPES: ReadonlyMap<string, BuiltinPropType> = new Map([
  ["class", "Text"],
  ["id", "Text"],
  ["role", "Text"],
  ["test-id", "Text"],
  ["style", "Style"],
]);

// An `aria-label` is the accessible name of whatever element it lands on, so it is held to a Text
// on a tile that renders none too; anything else is announced as its show.
const EVERY_TILE: ReadonlyMap<string, BuiltinPropType> = new Map([["aria-label", "Text"]]);

// The props of the table a renderer reads off the element's props, which a user tile's call site
// is merged onto. A builtin lowers the others from its own arguments, so one written on a user tile
// is data for `$el` alone.
const MERGED_ONTO_ROOT: ReadonlySet<string> = new Set([
  "disabled",
  "readonly",
  "auto-complete",
  "loading",
  "level",
  "external",
  "alt",
]);

/**
 * The types `prop` is held to where it is written on a builtin's own call, `kinds` holding that
 * builtin, or on a user tile whose root may render each of `kinds`. None for a prop left untyped
 * on them all.
 */
export function builtinPropTypes(
  prop: string,
  kinds: ReadonlySet<string>,
  on: "builtin" | "user-tile",
): ReadonlySet<BuiltinPropType> {
  const every = EVERY_TILE.get(prop);
  if (every !== undefined) return new Set([every]);
  const types = [...kinds].map((kind) => {
    const own = on === "builtin" || MERGED_ONTO_ROOT.has(prop);
    return (own ? BY_TILE.get(kind)?.get(prop) : undefined) ?? COMMON_PROP_TYPES.get(prop);
  });
  return new Set(types.filter((type) => type !== undefined));
}
