import {
  type Expr,
  isBlock,
  isStateStyle,
  isTileExpr,
  propId,
  type TileExpr,
  type TileProp,
  writtenProp,
} from "./ast.ts";
import { HANDLER_NAMES } from "./ui-lifts.ts";

/** Whether what `tile` is written with under `name` is wiring, and no prop of what it renders. */
export function isWiring(tile: string, name: string): boolean {
  if (HANDLER_NAMES.has(name)) return true;
  if (name === "key") return true;
  if (tile === "link" && (name === "prefetch" || name === "prefetch-args")) return true;
  // On every tile, in either spelling: a control's own `bind` field carries the lvalue, and as data
  // it would read the slot for nothing, here or in a user tile's call-site props.
  if (name === "bind") return true;
  // An `error` tile walks its `field` path itself and renders nothing where a step reaches no
  // value (`.get` on a `None`, an index past a List's end), which a read of it would panic on.
  // Only the path's index keys are evaluated, and a key's own read can still panic.
  if (tile === "error" && name === "field") return true;
  return false;
}

/** One field of the `$el` an event on a tile hands its reducers. */
export type ElField = { readonly name: string; readonly value: Expr };

/**
 * What the call `t` writes for `$el`: its block, then the named arguments the block does not write
 * as well. `aria` is whether it writes any, in either spelling, which `$el` holds as one map.
 */
export function elFields(
  t: TileExpr & { kind: "TileCall" },
  block: readonly TileProp[] = t.props,
): { readonly fields: readonly ElField[]; readonly aria: boolean } {
  const fields: ElField[] = [];
  let aria = false;
  const add = (name: string, value: Expr): void => {
    if (isWiring(t.name, name) || name === "style") return;
    // Style, as the `style` block is, and no data for a reducer.
    if (isStateStyle(name, value) && isBlock(value)) return;
    if (name === "aria" || name.startsWith("aria-")) aria = true;
    else fields.push({ name, value });
  };
  for (const p of block) add(p.name, p.value);
  for (const a of t.args) {
    if (a.name === undefined || isTileExpr(a.value)) continue;
    if (writtenProp(t, propId(a.name, a.value), block)?.value !== a.value) continue;
    add(a.name, a.value);
  }
  return { fields, aria };
}
