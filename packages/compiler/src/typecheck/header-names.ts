import { unaliasType } from "../assignable.ts";
import type { Expr, TypeExpr } from "../ast.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { inferType } from "./infer.ts";
import { forEachEnd } from "./request-fields.ts";

const KEYED: ReadonlySet<string> = new Set(["get", "get-or", "has"]);

/**
 * Warns (W0241) of a header looked up by a name with a capital in it, which finds nothing: those of
 * an answer are kept under their names in small letters.
 */
export function checkHeaderName(
  e: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (!KEYED.has(e.method) || !e.args[0]) return;
  const { receiver } = e;
  if (receiver.kind !== "FieldAccess" || receiver.field !== "headers") return;
  if (!isAnswer(inferType(receiver.base, sym, ctx), sym)) return;
  forEachEnd(e.args[0], sym, ctx, (end) => {
    if (end.kind !== "Str" || end.value === end.value.toLowerCase()) return;
    const kept = end.value.toLowerCase();
    errors.push({
      code: "W0241",
      kind: "capital-in-header-name",
      severity: "warning",
      message:
        `"${end.value}" names no header here, as the headers of an answer are kept under their ` +
        `names in small letters — write "${kept}"`,
      pos: end.pos,
      didYouMean: [kept],
    });
  });
}

/** Whether `t` is what an HTTP request answers: an `HttpError`, or a response decoded whole. */
function isAnswer(t: TypeExpr | null, sym: SymbolTable): boolean {
  const record = unaliasType(t, sym);
  if (record?.kind !== "TypeRecord") return false;
  const status = record.fields.find((f) => f.name === "status")?.type;
  return status?.kind === "TypeRef" && status.name === "HttpStatus";
}
