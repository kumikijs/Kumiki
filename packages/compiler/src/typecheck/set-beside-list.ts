import { unaliasType } from "../assignable.ts";
import type { Expr, TypeExpr } from "../ast.ts";
import type { SymbolTable } from "./context.ts";
import { partsBeside } from "./parts-beside.ts";

/** Reads each list literal `e` writes where a `type` has a `Set` as the Set of its items. */
export function readSetLiterals(e: Expr, type: TypeExpr | null, sym: SymbolTable): void {
  if (type === null) return;
  if (e.kind === "ListLit" && isContainer(type, "Set", sym)) e.asSet = true;
  for (const [part, of] of partsBeside(e, type, sym)) readSetLiterals(part, of, sym);
}

/**
 * Whether one of two compared values is a `Set` and the other a `List`, each read by its type at the
 * top alone: a Set is equal to no List, the empty one included.
 */
export function isSetBesideList(
  a: readonly [Expr, TypeExpr | null],
  b: readonly [Expr, TypeExpr | null],
  sym: SymbolTable,
): boolean {
  const list = [a, b].find(([, type]) => isContainer(type, "List", sym));
  const set = [a, b].find(([, type]) => isContainer(type, "Set", sym));
  return list !== undefined && set !== undefined && !isWrittenAsSet(list[0]);
}

const isContainer = (t: TypeExpr | null, name: "List" | "Set", sym: SymbolTable): boolean => {
  const u = unaliasType(t, sym);
  return u?.kind === "TypeApp" && u.name === name;
};

/** Whether every value `e` may have is a list literal read as a Set. */
function isWrittenAsSet(e: Expr): boolean {
  switch (e.kind) {
    case "ListLit":
      return e.asSet === true;
    case "IfExpr":
      return isWrittenAsSet(e.consequent) && isWrittenAsSet(e.alternate);
    case "LetIn":
      return isWrittenAsSet(e.body);
    case "MatchExpr":
      return e.arms.every((arm) => isWrittenAsSet(arm.body));
    default:
      return false;
  }
}
