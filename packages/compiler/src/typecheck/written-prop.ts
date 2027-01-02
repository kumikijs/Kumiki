import { type Expr, isStateStyle, literalEntries } from "../ast.ts";
import type { Ctx, SymbolTable } from "./context.ts";
import { forEachBranch } from "./tile-props.ts";

/** Visits `prop` as a tile is written with it, or each prop of the block of a state it is. */
export function forEachStyleProp(
  prop: string,
  value: Expr,
  sym: SymbolTable,
  ctx: Ctx,
  visit: (prop: string, value: Expr, scope: Ctx) => void,
): void {
  if (!isStateStyle(prop, value)) {
    visit(prop, value, ctx);
    return;
  }
  forEachBranch(value, sym, ctx, (block, scope) => {
    for (const entry of literalEntries(block) ?? []) visit(entry.name, entry.value, scope);
  });
}

/** Visits each value a prop may come to: at the end of every branch, and at every breakpoint. */
export function forEachPropValue(
  value: Expr,
  sym: SymbolTable,
  ctx: Ctx,
  visit: (value: Expr) => void,
): void {
  forEachBranch(value, sym, ctx, (v, scope) => {
    const entries = literalEntries(v);
    if (entries === null) visit(v);
    for (const entry of entries ?? []) forEachBranch(entry.value, sym, scope, visit);
  });
}
