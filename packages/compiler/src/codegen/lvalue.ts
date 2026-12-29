import type { Lvalue } from "../ast.ts";
import { isUnwrapStep, type PathStep, UNWRAP_SEGMENT } from "./path-segment.ts";

/** The slot `lv` writes, whole or through a path into it. */
export function lvalueRootName(lv: Lvalue): string {
  while (lv.kind !== "LSlot") lv = lv.base;
  return lv.name;
}

/** The steps from its slot to what `lv` writes, none where that is the whole of it. */
export function lvalueSteps(lv: Lvalue): PathStep[] {
  const steps: PathStep[] = [];
  for (let cur = lv; cur.kind !== "LSlot"; cur = cur.base) {
    if (cur.kind === "LIndex") steps.unshift({ at: cur.index });
    else steps.unshift(isUnwrapStep(cur.field, cur.accessKind) ? UNWRAP_SEGMENT : cur.field);
  }
  return steps;
}
