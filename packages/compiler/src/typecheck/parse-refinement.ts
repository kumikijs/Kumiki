import { assignable, refinementsOf, typeToString } from "../assignable.ts";
import type { Expr, Refinement, TypeExpr } from "../ast.ts";
import { qualifiedMember } from "../builtin-calls.ts";
import { qualifierType } from "../parse-reading.ts";
import { showArg } from "../refinements.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { inferType, isKnown, isPrimNamed, prim } from "./infer.ts";

/**
 * The type a `parse` reads its text as, or `null` when `e` is no reading. A `T.parse` whose
 * argument is not a `Text` is left to the E0201 that argument gets.
 */
function readingType(e: Expr, sym: SymbolTable, ctx: Ctx): TypeExpr | null {
  if (e.kind === "Call") {
    if (qualifiedMember(e.callee) !== "parse" || e.args.length !== 1) return null;
    const arg = inferType(e.args[0] as Expr, sym, ctx);
    const text = prim("Text", e.pos);
    if (arg !== null && isKnown(arg, sym) && !assignable(arg, text, sym)) return null;
    return qualifierType(e.callee.slice(0, e.callee.indexOf(".")), e.pos, sym);
  }
  const member = e.kind === "FieldAccess" ? e.field : e.kind === "MethodCall" ? e.method : null;
  if (member !== "parse-int" && member !== "parse-float") return null;
  const text = e.kind === "FieldAccess" ? e.base : e.kind === "MethodCall" ? e.receiver : null;
  if (text === null || !isPrimNamed(inferType(text, sym, ctx), sym, "Text")) return null;
  return prim(member === "parse-int" ? "Int" : "Float", e.pos);
}

const refinementText = (r: Refinement): string =>
  r.args.length === 0 ? r.pred : `${r.pred}(${r.args.map((_, i) => showArg(r, i)).join(", ")})`;

const sameRefinement = (a: Refinement, b: Refinement): boolean =>
  a.pred === b.pred &&
  a.args.length === b.args.length &&
  a.args.every((arg, i) => arg === b.args[i]);

/**
 * `t` as written. Not `typeToString`, which drops an inline `nominal` or `where`: the message
 * names the refinement the reading skips, so the type it belongs to has to show it.
 */
function shownType(t: TypeExpr): string {
  if (t.kind === "TypeRefinement") {
    return `${shownType(t.inner)} where ${refinementText(t.refinement)}`;
  }
  if (t.kind === "TypeNominal" && t.refinement !== undefined) {
    return `nominal ${shownType(t.inner)} where ${refinementText(t.refinement)}`;
  }
  return typeToString(t);
}

const withArticle = (name: string): string => `${/^[AEIOU]/i.test(name) ? "an" : "a"} ${name}`;

/**
 * E0242 when `e` is a `parse` landing where `Option(U)` is declared, and reads its text as a type
 * that does not carry a refinement `U` does. Such a parse answers `Some` for text `U` refuses,
 * holding a `U` its own type refuses, where `U.parse` would answer `None`.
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
  const read = typeToString(reading);
  const held = named
    ? `${withArticle(shown)} would hold a value its type refuses`
    : "that type would hold a value it refuses";
  const parse = named
    ? `read it with ${landing.name}.parse`
    : "declare the type with `type` and read it with that name's parse";
  // A reading by the same predicate with other arguments reads other text, so the landing's own
  // parse could widen or narrow it: the place's type is offered too.
  const rival = carried.find((c) => c.pred === skipped.pred);
  const fix =
    rival === undefined
      ? `${parse[0]?.toUpperCase()}${parse.slice(1)}, which answers None for that text`
      : `${read} carries "${refinementText(rival)}" instead: declare this place as Option(${read}) ` +
        `to keep that reading, or ${parse}, which answers None for that text`;
  return {
    code: "E0242",
    kind: "parse-skips-refinement",
    message:
      `This parse reads its text as ${read}, but an Option(${shown}) is required here, and ${read} ` +
      `does not carry the refinement "${refinementText(skipped)}" of ${shown}, so it can answer ` +
      `Some for text that ${named ? shown : "type"} refuses, and ${held}. ${fix}`,
    pos: e.pos,
  };
}
