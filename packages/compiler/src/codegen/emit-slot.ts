import { refinementsOf } from "../assignable.ts";
import type { SlotDef, TypeExpr } from "../ast.ts";
import { carriesNestedRefinement } from "../refinement-positions.ts";
import { cannotThrow } from "./cannot-throw.ts";
import { type GenCtx, makeEvalCtx, propertyKey } from "./context.ts";
import { refinementJs, refinementToJs } from "./emit-type.ts";
import { jsOfExpr } from "./expr.ts";
import { slotTypeKey } from "./slot-type-key.ts";

export function slotGate(t: TypeExpr, gen: GenCtx): "walk" | "chain" | "none" {
  if (carriesNestedRefinement(t, gen)) return "walk";
  return refinementJs(t, gen) !== undefined ? "chain" : "none";
}

/**
 * Emit the `_slots = { ... }` object literal body for all slot definitions: with each slot's
 * {@link slotTypeKey} when `typeKeys`, and with what reads a value given to it when `hostWrites`.
 */
export function emitSlots(
  slots: SlotDef[],
  gen: GenCtx,
  { typeKeys = false, hostWrites = false }: { typeKeys?: boolean; hostWrites?: boolean },
): string[] {
  const lines: string[] = [];
  const nested = gen.refinements;
  lines.push("const _slots = {");
  for (const s of slots) {
    const gate = slotGate(s.type, gen);
    const deep = gate === "walk" ? nested.explainerOf(s.type) : undefined;
    if (gate === "walk" && deep === undefined) {
      throw new Error(`slot "${s.name}": a type carrying a nested refinement lowered to no walk`);
    }
    const refine = gate === "chain" ? refinementJs(s.type, gen) : undefined;
    const rs = refinementsOf(s.type, gen);
    const first = rs[0];
    const init = jsOfExpr(s.init, makeEvalCtx(gen, new Set()));
    // An initial value that can throw is computed where its throw is kept for the mount to report.
    const meta = [
      cannotThrow(s.init)
        ? `value: ${init}`
        : `..._s.slotInitial(${JSON.stringify(s.name)}, () => (${init}))`,
    ];
    if (refine) meta.push(`refine: ${refine}`);
    if (deep) meta.push(`refineFailure: ${deep}`);
    if (first && gate === "chain") {
      meta.push(`refineKind: ${JSON.stringify(first.pred)}`);
      meta.push(`refineArgs: ${JSON.stringify(first.args)}`);
    }
    const parts = rs.flatMap((r) => {
      const js = refinementToJs(r);
      return js === undefined
        ? []
        : [
            `{ kind: ${JSON.stringify(r.pred)}, args: ${JSON.stringify(r.args)}, ` +
              `refine: ${js} }`,
          ];
    });
    if (gate === "chain" && parts.length > 1) {
      meta.push(`refineAll: [${parts.join(", ")}]`);
    }
    if (s.modifier === "transient") meta.push("transient: true");
    if (s.modifier === "volatile") meta.push("volatile: true");
    const read = hostWrites ? gen.decoders.readerOf(s.type) : undefined;
    if (read) meta.push(`read: ${read}`);
    if (typeKeys) meta.push(`typeKey: ${JSON.stringify(slotTypeKey(s.type, gen))}`);
    lines.push(`  ${propertyKey(s.name)}: { ${meta.join(", ")} },`);
  }
  lines.push("};");
  return lines;
}
