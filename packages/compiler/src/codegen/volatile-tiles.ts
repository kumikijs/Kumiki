import type { Expr, ReducerDef, Statement, TileExpr } from "../ast.ts";
import { assertNever, isTileExpr, writtenProp } from "../ast.ts";
import { contentArg } from "../builtins.ts";
import { handedOver } from "../handed-over.ts";
import { RESERVED_BIND_NAMES } from "../reserved-binds.ts";
import { namesAny, takesVolatile } from "../takes-volatile.ts";
import { walkExpr } from "../typecheck/expr-walk.ts";
import { patternBinds } from "../typecheck/nested-scopes.ts";
import type { EvalCtx, GenCtx } from "./context.ts";

/** The controls a text is typed into or chosen from. */
const TEXT_CONTROLS: ReadonlySet<string> = new Set([
  "input",
  "textarea",
  "editable",
  "select",
  "radio",
]);

export function isVolatileSlot(name: string, gen: GenCtx): boolean {
  return gen.slots.some((s) => s.name === name && s.modifier === "volatile");
}

/** Whether `e` reads a `volatile` slot, itself or through a name `ctx` holds one's value under. */
export function readsVolatile(e: Expr, ctx: EvalCtx): boolean {
  return namesAny(e, (name) =>
    ctx.localBinds.has(name)
      ? ctx.volatileBinds?.has(name) === true
      : isVolatileSlot(name, ctx.gen),
  );
}

/** Note that each of `names`, just declared in `ctx`, holds something of a `volatile` slot. */
export function holdVolatile(ctx: EvalCtx, names: readonly string[]): void {
  ctx.volatileBinds = new Set([...(ctx.volatileBinds ?? []), ...names]);
}

/**
 * Whether the text of `t`, a built-in tile whose events run the reducers `names`, goes to a
 * `volatile` slot or comes from one. The first key typed into a field tells nothing of that, and a
 * reducer that runs ahead of the one that keeps the text has yet to see it kept.
 */
export function isVolatileTile(
  t: TileExpr & { kind: "TileCall" },
  names: readonly string[],
  ctx: EvalCtx,
): boolean {
  const { gen } = ctx;
  if (!gen.slots.some((s) => s.modifier === "volatile")) return false;
  const written = (name: string): Expr | undefined => writtenProp(t, name, t.props)?.value;
  if (TEXT_CONTROLS.has(t.name)) {
    const content = contentArg(t)?.value;
    const shown = [
      ...["bind", "value", "selected"].map(written),
      content === undefined || isTileExpr(content) ? undefined : content,
    ];
    if (shown.some((e) => e !== undefined && readsVolatile(e, ctx))) return true;
  }
  const id = written("id");
  return gen.reducers.some(
    (r) =>
      names.includes(r.name) &&
      // Not a reducer on the tile of another id, which the event does not run.
      !(
        r.on.kind === "UiEvent" &&
        r.on.selector.id !== undefined &&
        id?.kind === "Str" &&
        id.value !== r.on.selector.id
      ) &&
      takesVolatile(r, (slot) => isVolatileSlot(slot, gen)),
  );
}
