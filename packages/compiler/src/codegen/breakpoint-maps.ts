import { unaliasType } from "../assignable.ts";
import { type Expr, isStateStyle, literalEntries, type TypeExpr } from "../ast.ts";
import { isResponsiveProp } from "../builtin-props.ts";
import type { EvalCtx } from "./context.ts";

/**
 * Whether the prop `name` written with `value` may style a tile by the width of the window: with a
 * value for each breakpoint, in the block of a state as well, or by hiding it. A value whose type is
 * not at hand may be such a map.
 */
export function mayFollowWidth(name: string, value: Expr, ctx: EvalCtx): boolean {
  if (name === "hidden") return true;
  if (isStateStyle(name, value)) {
    return outcomes(value).some((block) => {
      const entries = literalEntries(block);
      return entries === null
        ? mayBeMap(block, ctx)
        : entries.some((entry) => mayFollowWidth(entry.name, entry.value, ctx));
    });
  }
  return isResponsiveProp(name) && outcomes(value).some((each) => mayBeMap(each, ctx));
}

/** What `e` may come to: the end of each branch it has. */
function outcomes(e: Expr): Expr[] {
  switch (e.kind) {
    case "IfExpr":
      return [...outcomes(e.consequent), ...outcomes(e.alternate)];
    case "LetIn":
      return outcomes(e.body);
    case "MatchExpr":
      return e.arms.flatMap((arm) => outcomes(arm.body));
    default:
      return [e];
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
