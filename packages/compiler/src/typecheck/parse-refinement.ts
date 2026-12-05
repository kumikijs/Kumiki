import { refinementsOf, typeToString } from "../assignable.ts";
import type { Expr, Refinement, TypeExpr } from "../ast.ts";
import { qualifierType } from "../parse-reading.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { inferType, isPrimNamed, prim, qualifiedMember } from "./infer.ts";

/** The type a `parse` reads its text as, or `null` when `e` is no reading. */
function readingType(e: Expr, sym: SymbolTable, ctx: Ctx): TypeExpr | null {
  if (e.kind === "Call") {
    if (qualifiedMember(e.callee) !== "parse") return null;
    return qualifierType(e.callee.slice(0, e.callee.indexOf(".")), e.pos, sym);
  }
  const member =
    e.kind === "FieldAccess"
      ? e.field
      : e.kind === "MethodCall" && e.args.length === 0
        ? e.method
        : null;
  if (member !== "parse-int" && member !== "parse-float") return null;
  const text = e.kind === "FieldAccess" ? e.base : e.kind === "MethodCall" ? e.receiver : null;
  if (text === null || !isPrimNamed(inferType(text, sym, ctx), sym, "Text")) return null;
  return prim(member === "parse-int" ? "Int" : "Float", e.pos);
}

const refinementText = (r: Refinement): string =>
  r.args.length === 0
    ? r.pred
    : `${r.pred}(${r.args.map((a) => (typeof a === "string" ? JSON.stringify(a) : String(a))).join(", ")})`;

const sameRefinement = (a: Refinement, b: Refinement): boolean =>
  a.pred === b.pred &&
  a.args.length === b.args.length &&
  a.args.every((arg, i) => arg === b.args[i]);

/** `t` as written, the refinement an inline `nominal` or `where` puts on it included. */
function shownType(t: TypeExpr): string {
  if (t.kind === "TypeRefinement") {
    return `${shownType(t.inner)} where ${refinementText(t.refinement)}`;
  }
  if (t.kind === "TypeNominal" && t.refinement !== undefined) {
    return `nominal ${shownType(t.inner)} where ${refinementText(t.refinement)}`;
  }
  return typeToString(t);
}

/**
 * E0242 when `e` is a `parse` landing where `Option(U)` is declared, and reads its text as a type
 * that does not carry a refinement `U` does. Such a parse answers `Some` for text `U` refuses,
 * which the write's guard then rejects with the whole batch, where `U.parse` would answer `None`.
 */
export function parseSkipsRefinement(
  e: Expr,
  declared: TypeExpr,
  sym: SymbolTable,
  ctx: Ctx,
): KumikiError | null {
  if (declared.kind !== "TypeApp" || declared.name !== "Option") return null;
  const landing = declared.args[0];
  if (landing === undefined) return null;
  const reading = readingType(e, sym, ctx);
  if (reading === null) return null;
  const carried = refinementsOf(reading, sym);
  const skipped = refinementsOf(landing, sym).find(
    (r) => !carried.some((c) => sameRefinement(c, r)),
  );
  if (skipped === undefined) return null;
  const named = landing.kind === "TypeRef" && sym.types.get(landing.name)?.params.length === 0;
  const shown = shownType(landing);
  const fix = named
    ? `Read it with ${landing.name}.parse`
    : "Declare the type with `type` and read it with that name's parse";
  return {
    code: "E0242",
    kind: "parse-skips-refinement",
    message:
      `This parse reads its text as ${typeToString(reading)}, but an Option(${shown}) is required ` +
      `here, and ${typeToString(reading)} does not carry the refinement "${refinementText(skipped)}" ` +
      `of ${shown}, so it can answer Some for text that ${named ? shown : "type"} refuses, and that ` +
      `write is rejected. ${fix}, which answers None for that text`,
    pos: e.pos,
  };
}
