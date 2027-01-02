import { refinementsOf, typeToString, unaliasType } from "../assignable.ts";
import { type Expr, numberLiteral, type TypeDef, type TypeExpr, type TypeField } from "../ast.ts";
import { type DefIndex, referencesIn } from "../references.ts";
import {
  type RefinementArg,
  refinementBaseProblem,
  refinementHolds,
  refinementProblem,
} from "../refinements.ts";
import { primType } from "../stdlib-types.ts";
import { checkAgainst } from "./against.ts";
import { type KumikiError, pureScope, type SymbolTable } from "./context.ts";
import { checkExpr } from "./expr.ts";
import { type RouteChainResolver, routeReachedThroughCalls, routeReadsIn } from "./route-chain.ts";

/** The fields of the records a type definition writes that declare a default. */
function defaultedFields(t: TypeExpr): (TypeField & { default: Expr })[] {
  switch (t.kind) {
    case "TypeRecord":
      return t.fields.flatMap((f) => [
        ...(f.default ? [{ ...f, default: f.default }] : []),
        ...defaultedFields(f.type),
      ]);
    case "TypeUnion":
      return t.variants.flatMap((v) => v.payloads.flatMap(defaultedFields));
    case "TypeApp":
      return t.args.flatMap(defaultedFields);
    case "TypeNominal":
    case "TypeRefinement":
      return defaultedFields(t.inner);
    default:
      return [];
  }
}

/**
 * A type can be applied to any argument, so no literal is a value of its parameter: each reads as a
 * type of its own while the defaults its definition writes are held to their fields.
 */
function withParameterTypes(def: TypeDef, sym: SymbolTable): SymbolTable {
  if (def.params.length === 0) return sym;
  const types = new Map(sym.types);
  for (const name of def.params) {
    const body: TypeExpr = { kind: "TypeNominal", inner: primType("Decoder"), pos: def.pos };
    types.set(name, { kind: "TypeDef", name, params: [], body, pos: def.pos });
  }
  return { ...sym, types };
}

/**
 * The defaults a type's fields declare: each stands on its own as a slot's initial value does, is of
 * its field's type, and is one the field's predicates take, since a decoded record is held to them.
 */
export function checkFieldDefaults(
  def: TypeDef,
  sym: SymbolTable,
  errors: KumikiError[],
  index: DefIndex,
  routeChain: RouteChainResolver,
): void {
  const fields = defaultedFields(def.body);
  if (fields.length === 0) return;
  for (const { layer, name, pos } of referencesIn(def, index)) {
    if (layer === "slot") errors.push(derived(def, `slot "${name}"`, pos ?? def.pos));
  }
  const own = withParameterTypes(def, sym);
  for (const field of fields) {
    const value = field.default;
    for (const { name, pos } of routeReadsIn(value, sym)) {
      if (name === "route") errors.push(derived(def, '"route"', pos));
    }
    for (const { name, chain, pos } of routeReachedThroughCalls(value, sym, routeChain)) {
      errors.push(derived(def, `"${name}" through "${chain[0]}"`, pos));
    }
    const scope = pureScope("slot-init", [], value);
    checkExpr(value, sym, errors, scope);
    const judged = errors.length;
    checkAgainst(value, field.type, own, errors, scope);
    if (errors.length === judged) checkTaken(field, own, errors);
  }
}

const derived = (def: TypeDef, read: string, pos: KumikiError["pos"]): KumikiError => ({
  code: "E0304",
  kind: "derived-slot",
  message: `Type "${def.name}" reads ${read} in the default of a field; a default is part of the type, so it stands on its own: write a literal, or set the field in the reducer that takes the decoded value`,
  pos,
});

/** E0249 for a literal default that a predicate of its field refuses. */
function checkTaken(
  field: TypeField & { default: Expr },
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const literal = literalOf(field.default);
  const base = unaliasType(field.type, sym);
  if (literal === null || base === null) return;
  const refusing = refinementsOf(field.type, sym).find(
    (r) => !refinementHolds(r, literal) && !refinementProblem(r) && !refinementBaseProblem(r, base),
  );
  if (refusing === undefined) return;
  errors.push({
    code: "E0249",
    kind: "refused-default",
    message: `The default of "${field.name}" is refused by its type, ${typeToString(field.type)} (${refusing.pred}), so every record without the field fails to decode. Give a value the type takes, or make the field an Option`,
    pos: field.default.pos,
  });
}

const literalOf = (e: Expr): RefinementArg | null =>
  e.kind === "Str" ? e.value : (numberLiteral(e)?.value ?? null);
