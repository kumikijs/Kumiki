import { unaliasType } from "../assignable.ts";
import { type Expr, isStateStyle, literalEntries, type TypeExpr } from "../ast.ts";
import { isResponsiveProp } from "../builtin-props.ts";
import { patternBinds } from "../typecheck/nested-scopes.ts";
import { addBind, type EvalCtx } from "./context.ts";

/**
 * Whether the prop `name` written with `value` may style a tile by the width of the window: with a
 * value for each breakpoint, in the block of a state as well, or by hiding it. A value whose type is
 * not at hand may be such a map.
 */
export function mayFollowWidth(name: string, value: Expr, ctx: EvalCtx): boolean {
  if (name === "hidden") return true;
  if (isStateStyle(name, value)) {
    return outcomes(value, ctx).some(([block, inner]) => {
      const entries = literalEntries(block);
      return entries === null
        ? mayBeMap(block, inner)
        : entries.some((entry) => mayFollowWidth(entry.name, entry.value, inner));
    });
  }
  return isResponsiveProp(name) && outcomes(value, ctx).some((each) => mayBeMap(...each));
}

/** What `e` may come to: the end of each branch it has, among the names that are bound there. */
function outcomes(e: Expr, ctx: EvalCtx): [outcome: Expr, ctx: EvalCtx][] {
  switch (e.kind) {
    case "IfExpr":
      return [...outcomes(e.consequent, ctx), ...outcomes(e.alternate, ctx)];
    case "LetIn":
      return outcomes(e.body, addBind(ctx, e.name));
    case "MatchExpr":
      return e.arms.flatMap((arm) =>
        outcomes(
          arm.body,
          patternBinds(arm.pattern).reduce((inner, { name }) => addBind(inner, name), ctx),
        ),
      );
    default:
      return [[e, ctx]];
  }
}

function mayBeMap(e: Expr, ctx: EvalCtx): boolean {
  const { gen, localBinds } = ctx;
  const mayHoldMap = (type: TypeExpr | undefined): boolean =>
    type === undefined || unaliasType(type, gen)?.kind !== "TypePrim";
  switch (e.kind) {
    case "Num":
    case "Str":
    case "Bool":
    case "BinOp":
    case "UnaryOp":
    case "TokenRef":
      return false;
    case "Ref":
      return (
        localBinds.has(e.name) || mayHoldMap(gen.slots.find((slot) => slot.name === e.name)?.type)
      );
    case "Call":
      return mayHoldMap(gen.fns.find((fn) => fn.name === e.callee)?.ret);
    default:
      return true;
  }
}
