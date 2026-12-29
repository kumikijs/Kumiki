import { isUndecided, recordFieldType, unaliasType } from "../assignable.ts";
import type { Expr, Pos, TypeExpr } from "../ast.ts";
import { declaredPayloads } from "./against.ts";
import type { SymbolTable } from "./context.ts";
import { containerRead, mappedPlace } from "./fragment-result.ts";
import { receiverMemberResult } from "./infer.ts";

/** What a diagnostic calls a `{}` that nothing has given a type. */
export const EMPTY_BRACES = "{}, an empty Map, Set or record";

type EmptyBraces = Expr & { kind: "MapLit" };

/** Whether `e` is `{}`: the empty Map, the empty Set and the empty record alike. */
export function isEmptyBraces(e: Expr): e is EmptyBraces {
  return e.kind === "MapLit" && e.entries.length === 0;
}

/**
 * Records `declared`, the type of the place `e` lands in, for each `fold` in `e` that answers a
 * value of it and starts from a `{}`, which the accumulator's type is read off. To be called before
 * `e` is checked, since what the fragment does with `$1` is checked against that type.
 */
export function declareFolds(e: Expr, declared: TypeExpr | null, sym: SymbolTable): void {
  const d = unaliasType(declared, sym);
  if (declared === null || d === null || d.kind === "TypeRef") return;
  switch (e.kind) {
    case "IfExpr":
      declareFolds(e.consequent, declared, sym);
      declareFolds(e.alternate, declared, sym);
      return;
    case "LetIn":
      declareFolds(e.body, declared, sym);
      return;
    case "MatchExpr":
      for (const arm of e.arms) declareFolds(arm.body, declared, sym);
      return;
    case "ListLit":
      if (d.kind !== "TypeApp" || (d.name !== "List" && d.name !== "Set")) return;
      for (const item of e.items) declareFolds(item, d.args[0] ?? null, sym);
      return;
    case "TupleLit":
      if (d.kind !== "TypeApp" || d.name !== "Tuple") return;
      for (const [i, item] of e.items.entries()) declareFolds(item, d.args[i] ?? null, sym);
      return;
    case "MapLit":
      if (d.kind !== "TypeApp" || d.name !== "Map") return;
      for (const { value } of e.entries) declareFolds(value, d.args[1] ?? null, sym);
      return;
    case "RecordLit":
      if (d.kind !== "TypeRecord") return;
      for (const f of e.fields) declareFolds(f.value, recordFieldType(d, f.name), sym);
      return;
    case "Variant": {
      const payloads = declaredPayloads(d, e.name, e.pos);
      if (!Array.isArray(payloads)) return;
      for (const [i, p] of e.payload.entries()) declareFolds(p, payloads[i] ?? null, sym);
      return;
    }
    case "MethodCall": {
      const [init, fragment] = e.args;
      if (e.method === "fold" && init && fragment) {
        if (startsFromEmptyBraces(init)) sym.declaredFolds.set(e, declared);
        else declareFolds(init, declared, sym);
        return;
      }
      const there = containerRead(d, sym);
      const at = there && mappedPlace(there, e);
      if (there && at !== null) declareFolds(e.args[0] as Expr, there.args[at] ?? null, sym);
      else if (there && e.method === "flat-map" && e.args[0])
        declareFolds(e.args[0], declared, sym);
      // A member that answers its receiver's type lands the receiver in the same place.
      const answered = receiverMemberResult(d, e.method, e.args.length, sym, e.pos);
      if (e.method === "copy" || answered === d) declareFolds(e.receiver, declared, sym);
      return;
    }
    default:
      return;
  }
}

/**
 * Whether a `d` is never what `{}` is, the empty Map, Set or record. A name that resolves to nothing
 * is not read here: E0117 reports the name, not the value.
 */
export function refusesEmptyBraces(d: TypeExpr): boolean {
  switch (d.kind) {
    case "TypePrim":
    case "TypeUnion":
      return true;
    case "TypeApp":
      return REFUSES_EMPTY_BRACES.has(d.name);
    default:
      return false;
  }
}

const REFUSES_EMPTY_BRACES: ReadonlySet<string> = new Set(["List", "Option", "Result", "Tuple"]);

/** The record fields and the tuple items on the way to a part of a value. */
export type Path = readonly (string | number)[];
export type Placed = { readonly braces: EmptyBraces; readonly at: Path };

/** Each `{}` that `init` is, or holds in a record's field or a tuple's item. */
export function emptyBracesIn(init: Expr, at: Path = []): readonly Placed[] {
  if (isEmptyBraces(init)) return [{ braces: init, at }];
  if (init.kind === "RecordLit") {
    return init.fields.flatMap((f) => emptyBracesIn(f.value, [...at, f.name]));
  }
  if (init.kind === "TupleLit") {
    return init.items.flatMap((item, i) => emptyBracesIn(item, [...at, i]));
  }
  return [];
}

export function startsFromEmptyBraces(init: Expr): boolean {
  return emptyBracesIn(init).length > 0;
}

/** The type of the part of a `type` that is `at`, or `null` where it has none. */
export function typeAt(type: TypeExpr | null, at: Path, sym: SymbolTable): TypeExpr | null {
  return at.reduce<TypeExpr | null>((within, step) => {
    const t = unaliasType(within, sym);
    if (typeof step === "string") {
      return t?.kind === "TypeRecord" ? recordFieldType(t, step) : null;
    }
    return t?.kind === "TypeApp" && t.name === "Tuple" ? (t.args[step] ?? null) : null;
  }, type);
}

/**
 * Whether `init` may be a value of `declared` as far as its `{}`s tell: each stands where that type
 * has a place that takes one. A field the type lacks is left to the check of `init` against it.
 */
export function takesEmptyBraces(declared: TypeExpr, init: Expr, sym: SymbolTable): boolean {
  const takes = (type: TypeExpr | null, [step, ...rest]: Path): boolean => {
    const t = unaliasType(type, sym);
    if (step === undefined) {
      if (t?.kind === "TypeRecord") return t.fields.length === 0;
      return t === null || !refusesEmptyBraces(t);
    }
    const holdsParts =
      typeof step === "string"
        ? t?.kind === "TypeRecord"
        : t?.kind === "TypeApp" && t.name === "Tuple";
    if (!holdsParts) return false;
    const part = typeAt(t, [step], sym);
    return part === null || takes(part, rest);
  };
  return emptyBracesIn(init).every(({ at }) => takes(declared, at));
}

/** What nothing decides of a `{}`: which of the three it is, or what the keys of a Map or a Set are. */
export type Undecided = {
  readonly pos: Pos;
  readonly of: "kind" | "Map" | "Set";
};

/** Each `{}` of `init` that `type`, the accumulator's, leaves undecided. */
export function undecidedBraces(
  init: Expr,
  type: TypeExpr | null,
  sym: SymbolTable,
): readonly Undecided[] {
  return emptyBracesIn(init).flatMap(({ braces: { pos }, at }): Undecided[] => {
    const t = unaliasType(typeAt(type, at, sym), sym);
    if (t === null || isUndecided(t)) return [{ pos, of: "kind" }];
    if (t.kind !== "TypeApp" || (t.name !== "Map" && t.name !== "Set")) return [];
    return t.args[0] && isUndecided(t.args[0]) ? [{ pos, of: t.name }] : [];
  });
}
