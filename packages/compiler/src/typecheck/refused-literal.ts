import { recordFieldType, refinementsOf, unaliasType } from "../assignable.ts";
import {
  type Expr,
  type Lvalue,
  numberLiteral,
  type Pos,
  type Refinement,
  type SlotDef,
  type TypeExpr,
} from "../ast.ts";
import { containerPositions } from "../refinement-positions.ts";
import {
  type RefinementArg,
  refinementBaseProblem,
  refinementHolds,
  refinementProblem,
  showArg,
} from "../refinements.ts";
import { unwrappedType } from "./against.ts";
import type { KumikiError, SymbolTable } from "./context.ts";

/** What the slot's declared default may hold in a place, or `null` where that is not known. */
type Initial = readonly Expr[] | null;

/** A place in a slot: its type, and whether it is in a row, an entry or a member. */
type Place = { readonly type: TypeExpr; readonly initial: Initial; readonly inCollection: boolean };

type Literal = { readonly value: RefinementArg; readonly shown: string; readonly pos: Pos };

/**
 * E0247 for each literal in `rhs`, written to `lv`, that a refinement of the slot refuses where it
 * lands. The reducer's batch is discarded each time that write is made, so the literal is a mistake
 * whatever the slot holds then. What the slot's declared default holds in the same place is taken.
 */
export function refusedLiterals(lv: Lvalue, rhs: Expr, sym: SymbolTable): KumikiError[] {
  const slot = slotOf(lv, sym);
  const errors: KumikiError[] = [];
  if (slot === undefined) return errors;

  const judge = (e: Expr, place: Place): void => {
    const literal = literalOf(e);
    if (literal === null) {
      for (const [inner, at] of parts(e, place, sym)) judge(inner, at);
      return;
    }
    const { type, initial } = place;
    const refusing = refinementsOf(type, sym).find((r) => refuses(r, type, literal, sym));
    if (refusing === undefined || initial === null) return;
    const held = initial.map(literalOf);
    if (held.some((h) => h === null || h.value === literal.value)) return;
    errors.push(refusal(slot, literal, refusing, place, held as Literal[]));
  };

  const place = placeOf(lv, sym);
  if (place !== null) judge(rhs, place);
  if (lv.kind === "LIndex") {
    const key = keyPlace(lv, sym);
    if (key !== null) judge(lv.index, key);
  }
  return errors;
}

/** Whether `r` refuses `literal`. One that is itself a mistake, reported where it is written, does not. */
function refuses(r: Refinement, type: TypeExpr, { value }: Literal, sym: SymbolTable): boolean {
  // Asked first: one whose pattern does not compile cannot be tried on a value.
  if (refinementProblem(r) || refinementHolds(r, value)) return false;
  const base = unaliasType(type, sym);
  return base !== null && !refinementBaseProblem(r, base);
}

function refusal(
  slot: SlotDef,
  { value, shown, pos }: Literal,
  r: Refinement,
  { inCollection }: Place,
  held: readonly Literal[],
): KumikiError {
  const refinement =
    r.args.length === 0 ? r.pred : `${r.pred}(${r.args.map((_, i) => showArg(r, i)).join(", ")})`;
  const [initial] = held;
  const besides = !inCollection
    ? initial && `, or put back ${initial.shown}, which the slot's declared default holds here`
    : value === "" &&
      ". An entry that starts out empty is kept in a slot of its own, as that slot's default, and added once it is filled in";
  return {
    code: "E0247",
    kind: "refused-literal",
    message:
      `Slot "${slot.name}" cannot hold ${shown} here (${refinement}), so this write discards all ` +
      `the reducer writes and emits. Write a value the refinement takes${besides || ""} (see docs/spec/forms.md)`,
    pos,
  };
}

function literalOf(e: Expr): Literal | null {
  if (e.kind === "Str") return { value: e.value, shown: JSON.stringify(e.value), pos: e.pos };
  const number = numberLiteral(e);
  return number && { value: number.value, shown: number.raw, pos: e.pos };
}

/** The expressions `e` is made of that land in `place` or below it, each with where it does. */
function parts(e: Expr, place: Place, sym: SymbolTable): [Expr, Place][] {
  switch (e.kind) {
    case "IfExpr":
      return [
        [e.consequent, place],
        [e.alternate, place],
      ];
    case "LetIn":
      return [[e.body, place]];
    case "MatchExpr":
      return e.arms.map((arm) => [arm.body, place]);
    case "RecordLit":
      return e.fields.flatMap((f) => {
        const field = fieldOf(place, f.name, sym);
        return field ? [[f.value, field] as [Expr, Place]] : [];
      });
    case "Variant":
      return e.payload.flatMap((p, i) => {
        const payload = payloadOf(place, e.name, i, sym);
        return payload ? [[p, payload] as [Expr, Place]] : [];
      });
    case "TupleLit":
      return e.items.flatMap((item, i) => {
        const at = itemOf(place, i, sym);
        return at ? [[item, at] as [Expr, Place]] : [];
      });
    case "ListLit": {
      const member = elementOf(place, sym);
      return member ? e.items.map((item) => [item, member]) : [];
    }
    case "MapLit": {
      const [key, value] = entryOf(place, sym);
      return e.entries.flatMap((entry) => [
        ...(key ? [[entry.key, key] as [Expr, Place]] : []),
        ...(value ? [[entry.value, value] as [Expr, Place]] : []),
      ]);
    }
    case "MethodCall":
      return updateParts(e, place, sym);
    default:
      return [];
  }
}

/** What an update of a collection or a record puts into it. */
function updateParts(
  e: Expr & { kind: "MethodCall" },
  place: Place,
  sym: SymbolTable,
): [Expr, Place][] {
  const [first, second] = e.args;
  if (first === undefined) return [];
  const [key, value] = entryOf(place, sym);
  const member = elementOf(place, sym);
  switch (e.method) {
    case "push":
    case "add":
      // Neither replaces what the receiver holds, so what is refused there still is.
      return [[e.receiver, place], ...(member ? [[first, member] as [Expr, Place]] : [])];
    case "concat":
    case "union":
      return [
        [e.receiver, place],
        [first, place],
      ];
    case "merge":
      return [[first, place]];
    case "insert":
      return [
        ...(key ? [[first, key] as [Expr, Place]] : []),
        ...(second && value ? [[second, value] as [Expr, Place]] : []),
      ];
    case "update":
      return second && value ? [[second, value]] : [];
    case "copy":
      return first.kind === "RecordLit" ? parts(first, place, sym) : [];
    default:
      return [];
  }
}

function slotOf(lv: Lvalue, sym: SymbolTable): SlotDef | undefined {
  let root = lv;
  while (root.kind !== "LSlot") root = root.base;
  return sym.slots.get(root.name);
}

function placeOf(lv: Lvalue, sym: SymbolTable): Place | null {
  if (lv.kind === "LSlot") {
    const slot = sym.slots.get(lv.name);
    return slot ? { type: slot.type, initial: [slot.init], inCollection: false } : null;
  }
  const base = placeOf(lv.base, sym);
  if (base === null) return null;
  if (lv.kind === "LIndex") return elementOf(base, sym) ?? entryOf(base, sym)[1];
  return fieldOf(base, lv.field, sym) ?? (lv.field === "get" ? unwrapped(base, sym) : null);
}

/** Where the key of the entry `lv` writes is. */
function keyPlace(lv: Lvalue & { kind: "LIndex" }, sym: SymbolTable): Place | null {
  const base = placeOf(lv.base, sym);
  return base && entryOf(base, sym)[0];
}

/** `initial` one step down, by `step`, which answers `null` for an expression it cannot read. */
function below(initial: Initial, step: (e: Expr) => Initial): Initial {
  const held: Expr[] = [];
  for (const e of initial ?? []) {
    const inner = step(e);
    if (inner === null) return null;
    held.push(...inner);
  }
  return initial && held;
}

function fieldOf(place: Place, name: string, sym: SymbolTable): Place | null {
  const record = unaliasType(place.type, sym);
  const type = record?.kind === "TypeRecord" ? recordFieldType(record, name) : null;
  if (type === null) return null;
  const initial = below(place.initial, (e) =>
    e.kind === "RecordLit" ? e.fields.filter((f) => f.name === name).map((f) => f.value) : null,
  );
  return { ...place, type, initial };
}

function payloadOf(place: Place, tag: string, i: number, sym: SymbolTable): Place | null {
  const union = unaliasType(place.type, sym);
  const type =
    union?.kind === "TypeUnion"
      ? union.variants.find((v) => v.name === tag)?.payloads[i]
      : union?.kind === "TypeApp" && (union.name === "Option" || union.name === "Result")
        ? union.args[tag === "Err" ? 1 : 0]
        : undefined;
  if (type === undefined) return null;
  const initial = below(place.initial, (e) =>
    e.kind === "Variant" ? (e.name === tag ? e.payload.slice(i, i + 1) : []) : null,
  );
  return { ...place, type, initial };
}

/** What a `.get` step reaches: the payload of a `Some` or an `Ok`. */
function unwrapped(place: Place, sym: SymbolTable): Place | null {
  const union = unaliasType(place.type, sym);
  const type = union && unwrappedType(union, sym);
  if (!type) return null;
  const initial = below(place.initial, (e) =>
    e.kind === "Variant" ? (e.name === "Some" || e.name === "Ok" ? e.payload : []) : null,
  );
  return { ...place, type, initial };
}

function itemOf(place: Place, i: number, sym: SymbolTable): Place | null {
  const tuple = unaliasType(place.type, sym);
  const type = tuple?.kind === "TypeApp" && tuple.name === "Tuple" ? tuple.args[i] : undefined;
  if (type === undefined) return null;
  const initial = below(place.initial, (e) =>
    e.kind === "TupleLit" ? e.items.slice(i, i + 1) : null,
  );
  return { ...place, type, initial };
}

/** An element of a List or a member of a Set: any the default holds may be in its place. */
function elementOf(place: Place, sym: SymbolTable): Place | null {
  const t = unaliasType(place.type, sym);
  if (t?.kind !== "TypeApp" || (t.name !== "List" && t.name !== "Set")) return null;
  const [type] = containerPositions(t, sym);
  if (type === undefined) return null;
  const initial = below(place.initial, (e) => {
    if (e.kind === "ListLit") return e.items;
    return e.kind === "MapLit" && e.entries.length === 0 ? [] : null;
  });
  return { type, initial, inCollection: true };
}

/** The key and the value of an entry of a Map: any the default holds may be in its place. */
function entryOf(place: Place, sym: SymbolTable): [Place, Place] | [null, null] {
  const t = unaliasType(place.type, sym);
  const [key, value] = t?.kind === "TypeApp" && t.name === "Map" ? t.args : [];
  if (key === undefined || value === undefined) return [null, null];
  const of = (part: "key" | "value", type: TypeExpr): Place => ({
    type,
    initial: below(place.initial, (e) =>
      e.kind === "MapLit" ? e.entries.map((entry) => entry[part]) : null,
    ),
    inCollection: true,
  });
  return [of("key", key), of("value", value)];
}
