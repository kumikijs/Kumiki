import type { Lvalue } from "../ast.ts";

/** The slot `lv` writes, whole or through a path into it. */
export function lvalueRootName(lv: Lvalue): string {
  while (lv.kind !== "LSlot") lv = lv.base;
  return lv.name;
}
