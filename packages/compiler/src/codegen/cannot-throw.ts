import type { Expr } from "../ast.ts";

/**
 * Whether computing `e` cannot throw: it is built of literals and names alone. A literal is a
 * number, text, a boolean or unit, or a list, set, map, record, tuple or variant holding nothing
 * else, and a name is only read. A read cannot throw only because the checker refuses each name
 * that could not be read there yet, such as a slot in a slot's initial value, read before the live
 * values exist (E0304, E0127, E0103, E0120).
 */
export function cannotThrow(e: Expr): boolean {
  switch (e.kind) {
    case "Num":
    case "Str":
    case "Bool":
    case "Unit":
    case "Ref":
      return true;
    case "UnaryOp":
      return e.op === "-" && e.rhs.kind === "Num";
    case "ListLit":
    case "TupleLit":
      return e.items.every(cannotThrow);
    case "RecordLit":
      return e.fields.every((f) => cannotThrow(f.value));
    case "MapLit":
      return e.entries.every((x) => cannotThrow(x.key) && cannotThrow(x.value));
    case "Variant":
      return e.payload.every(cannotThrow);
    default:
      return false;
  }
}
