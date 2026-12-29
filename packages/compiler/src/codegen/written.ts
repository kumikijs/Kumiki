import type { Expr, TileExpr } from "../ast.ts";
import { contentArg } from "../builtins.ts";
import type { EvalCtx } from "./context.ts";
import { propValue } from "./selector.ts";

const isPosition = (key: string): boolean => key === "pos" || key.endsWith("Pos");

const isRef = (written: unknown): written is Expr & { kind: "Ref" } =>
  (written as Partial<Expr> | null | undefined)?.kind === "Ref";

/**
 * A number for something the program writes, one for all that is written alike. A name in it counts
 * as what `ctx` says it stands for, so what a tile makes of its `$1` differs from call to call.
 */
export function writtenAs(written: unknown, { gen, standsFor }: EvalCtx): number {
  const meant = (part: unknown): number | undefined =>
    isRef(part) ? standsFor?.get(part.name) : undefined;
  const text = JSON.stringify(written, (key, part) =>
    isPosition(key) ? undefined : (meant(part) ?? part),
  );
  const number = meant(written) ?? gen.written.get(text) ?? gen.written.size;
  if (number === gen.written.size) gen.written.set(text, number);
  return number;
}

/** Says in `ctx` that `name` stands for what has the number `written`. */
export function letStandFor(ctx: EvalCtx, name: string, written: number): void {
  ctx.standsFor = new Map(ctx.standsFor).set(name, written);
}

const isLiteral = ({ kind }: Expr): boolean => kind === "Str" || kind === "Num" || kind === "Bool";

/** What says what a control holds, where it is bound to nothing. */
function shownBy(t: TileExpr & { kind: "TileCall" }, ctx: EvalCtx): Expr | undefined {
  if (t.name === "editable") return contentArg(t)?.value as Expr | undefined;
  return propValue(t, t.name === "radio" ? "selected" : "value", ctx);
}

/**
 * The number of a control: that of what it is bound to or shows, or, where that is nothing of the
 * program's state, of all that is written in it.
 */
export function controlWrittenAs(t: TileExpr & { kind: "TileCall" }, ctx: EvalCtx): number {
  const bind = propValue(t, "bind", ctx);
  const holds = bind ?? shownBy(t, ctx);
  if (!holds || isLiteral(holds)) return writtenAs([t.args, t.props], ctx);
  const id = bind ? undefined : propValue(t, "id", ctx);
  const choice = t.name === "radio" ? propValue(t, "value", ctx) : undefined;
  const numbers = [holds, id, choice].map((part) => part && writtenAs(part, ctx));
  return writtenAs(numbers, ctx);
}
