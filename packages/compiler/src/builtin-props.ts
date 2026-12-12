// No renderer reads a text as the value it spells: `open="false"` is a non-empty text and renders
// the modal open, `disabled="true"` leaves the button enabled, and a `List(Text)` of options renders
// an "undefined" option per entry. So the checker holds each value to its type (E0201). The table is
// published in stdlib.md.

/** `Options` is a `select`'s option list: records with a `Text` `label` and a `value`, and maybe more. */
export type BuiltinPropType = "Bool" | "Text" | "Float" | "Options";

type BuiltinPropRow = {
  readonly props: readonly string[];
  readonly type: BuiltinPropType;
  readonly tiles: readonly string[];
};

const INPUT_ELEMENTS: readonly string[] = [
  "button",
  "input",
  "textarea",
  "check",
  "radio",
  "select",
  "slider",
  "switch",
  "editable",
];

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

// An `aria-label` is the accessible name of whatever element it lands on, a user tile's root
// included; anything but a Text is announced as its show.
const EVERY_TILE: ReadonlyMap<string, BuiltinPropType> = new Map([["aria-label", "Text"]]);

// An image's `alt` is its name too. A user tile's call-site prop replaces its root's, so there an
// `alt` is held as it is on the image the root may render.
const AT_ROOT: ReadonlySet<string> = new Set(["alt"]);

/**
 * The type `prop` is held to on `tile`, a builtin or a user tile whose root may render each kind
 * in `rootKinds`; none for a prop left untyped.
 */
export function builtinPropType(
  tile: string,
  prop: string,
  rootKinds: ReadonlySet<string>,
): BuiltinPropType | undefined {
  const own = BY_TILE.get(tile)?.get(prop) ?? EVERY_TILE.get(prop);
  if (own !== undefined || !AT_ROOT.has(prop)) return own;
  for (const kind of rootKinds) {
    const atRoot = BY_TILE.get(kind)?.get(prop);
    if (atRoot !== undefined) return atRoot;
  }
  return undefined;
}
