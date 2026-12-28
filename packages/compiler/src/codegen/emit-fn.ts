import type { FnDef } from "../ast.ts";
import { bindRef, fnEvalCtx, fnVar, type GenCtx } from "./context.ts";
import { jsOfExpr } from "./expr.ts";

export function genFn(fn: FnDef, gen: GenCtx): string {
  const ctx = fnEvalCtx(fn, gen);
  const params = fn.params.map((p) => bindRef(ctx, p.name)).join(", ");
  return `function ${fnVar(fn.name)}(${params}) { return ${jsOfExpr(fn.body, ctx)}; }`;
}
