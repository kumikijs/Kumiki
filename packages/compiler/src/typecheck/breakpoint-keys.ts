import { nearestName } from "@kumikijs/runtime/text-distance";
import { type Expr, literalEntries } from "../ast.ts";
import { followsBreakpoints } from "../builtin-props.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { forEachBranch } from "./tile-props.ts";
import { forEachStyleProp } from "./written-prop.ts";

/**
 * Warns (W0235) on a key of a prop's value for each breakpoint that names none, so that the value
 * beside it is never used.
 */
export function checkBreakpointKeys(
  tile: string,
  prop: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const kinds = [...sym.tileKinds.merged(tile)];
  forEachStyleProp(prop, value, sym, ctx, (name, of, scope) => {
    if (!kinds.some((kind) => followsBreakpoints(kind, name))) return;
    forEachBranch(of, sym, scope, (v) => {
      for (const { name: key, pos } of literalEntries(v) ?? []) {
        if (sym.widths.has(key)) continue;
        const near = nearestName(key, [...sym.widths]);
        const hint = near === null ? "" : `; did you mean "${near}"?`;
        errors.push({
          code: "W0235",
          kind: "unknown-breakpoint",
          severity: "warning",
          message: `"${key}" is no breakpoint, so "${name}" never has its value: the keys are ${[...sym.widths].join(" / ")}${hint} (see docs/spec/style.md)`,
          pos,
        });
      }
    });
  });
}
