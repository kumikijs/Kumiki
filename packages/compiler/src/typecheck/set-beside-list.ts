import { unaliasType } from "../assignable.ts";
import type { Expr, TypeExpr } from "../ast.ts";
import type { SymbolTable } from "./context.ts";
import { partsBeside } from "./parts-beside.ts";

/**
 * Reads each list literal `e` writes where a `type` has a `Set` as the Set of its items, and answers
 * whether that changed how any is read.
 */
export function readSetLiterals(e: Expr, type: TypeExpr | null, sym: SymbolTable): boolean {
  if (type === null) return false;
  let read = e.kind === "ListLit" && !e.asSet && isContainer(type, "Set", sym);
  if (read && e.kind === "ListLit") e.asSet = true;
  for (const [part, of] of partsBeside(e, type, sym)) {
    if (readSetLiterals(part, of, sym)) read = true;
  }
  return read;
}

/**
 * Whether one of two compared values is a `Set` and the other a `List`, by their types at the top
 * alone: a Set is equal to no List, the empty one included.
 */
export function isSetBesideList(a: TypeExpr | null, b: TypeExpr | null, sym: SymbolTable): boolean {
  const is = (name: "List" | "Set") => [a, b].some((t) => isContainer(t, name, sym));
  return is("Set") && is("List");
}

const isContainer = (t: TypeExpr | null, name: "List" | "Set", sym: SymbolTable): boolean => {
  const u = unaliasType(t, sym);
  return u?.kind === "TypeApp" && u.name === name;
};
