import { recordFieldType, unaliasType } from "../assignable.ts";
import type { Expr, TypeExpr } from "../ast.ts";
import { ONE_OR_MANY } from "../stdlib-types.ts";
import { declaredPayloads } from "./against.ts";
import type { SymbolTable } from "./context.ts";

/**
 * The values `e` is written with, each beside the type it has where `e` is a value of `type`: a
 * branch of an `if` or a `match` and the body of a `let` have `type` itself. None where `e` is not
 * written with parts, or `type` has nothing at the places `e` writes.
 */
export function partsBeside(
  e: Expr,
  type: TypeExpr,
  sym: SymbolTable,
): (readonly [Expr, TypeExpr | null])[] {
  const d = unaliasType(type, sym);
  const args = (...names: string[]): readonly TypeExpr[] | null =>
    d?.kind === "TypeApp" && names.includes(d.name) ? d.args : null;
  switch (e.kind) {
    case "IfExpr":
      return [
        [e.consequent, type],
        [e.alternate, type],
      ];
    case "LetIn":
      return [[e.body, type]];
    case "MatchExpr":
      return e.arms.map((arm) => [arm.body, type]);
    case "ListLit": {
      const of = args("List", "Set", ONE_OR_MANY);
      return of ? e.items.map((item) => [item, of[0] ?? null]) : [];
    }
    case "TupleLit": {
      const of = args("Tuple");
      return of ? e.items.map((item, i) => [item, of[i] ?? null]) : [];
    }
    case "MapLit": {
      const of = args("Map");
      return of
        ? e.entries.flatMap(({ key, value }) => [
            [key, of[0] ?? null],
            [value, of[1] ?? null],
          ])
        : [];
    }
    case "RecordLit":
      return d?.kind === "TypeRecord"
        ? e.fields.map((f) => [f.value, recordFieldType(d, f.name)])
        : [];
    case "Variant": {
      const payloads = d && declaredPayloads(d, e.name, e.pos);
      return Array.isArray(payloads) ? e.payload.map((p, i) => [p, payloads[i] ?? null]) : [];
    }
    default:
      return [];
  }
}
