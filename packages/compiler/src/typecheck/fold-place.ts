import { recordFieldType, unaliasType } from "../assignable.ts";
import type { Expr, TypeExpr } from "../ast.ts";
import { fragmentArgument, hasMember, UNIVERSAL_MEMBERS } from "../stdlib-members.ts";
import { declaredPayloads } from "./against.ts";
import type { SymbolTable } from "./context.ts";
import { walkExpr } from "./expr-walk.ts";
import { container, receiverMemberResult } from "./infer.ts";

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
        if (emptyBracesIn(init).length > 0) sym.declaredFolds.set(e, declared);
        return;
      }
      // A member that answers its receiver's type lands the receiver in the same place.
      if (receiverMemberResult(d, e.method, e.args.length, sym, e.pos) === d) {
        declareFolds(e.receiver, declared, sym);
      }
      return;
    }
    default:
      return;
  }
}

/** Where a `{}` stands in a value: the record fields and the tuple items on the way to it. */
type Step = string | number;
type Placed = { readonly braces: EmptyBraces; readonly at: readonly Step[] };

/** Each `{}` that `init` is, or holds in a record's field or a tuple's item. */
function emptyBracesIn(init: Expr, at: readonly Step[] = []): readonly Placed[] {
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

/** Each `{}` of `init` that `type`, the accumulator's, leaves undecided. */
export function undecidedBraces(
  init: Expr,
  type: TypeExpr | null,
  sym: SymbolTable,
): readonly Expr[] {
  return emptyBracesIn(init)
    .filter(({ at }) => {
      let t = unaliasType(type, sym);
      for (const step of at) {
        const part =
          typeof step === "string"
            ? t?.kind === "TypeRecord" && recordFieldType(t, step)
            : t?.kind === "TypeApp" && t.args[step];
        t = unaliasType(part || null, sym);
      }
      return t === null || (t.kind === "TypeRef" && t.name === "?");
    })
    .map(({ braces }) => braces);
}

/**
 * `init`'s type with each `{}` in it read as what `fragment` uses that part of `$1` as: a Map where
 * it calls a member only a Map has, as `$1.insert(k, v)` or `$1.byId.insert(k, v)` do, and a Set
 * where it calls one only a Set has. `written` is the type `init` has on its own.
 */
export function initAsUsed(init: Expr, written: TypeExpr | null, fragment: Expr): TypeExpr | null {
  return readAt(init, written, []);

  function readAt(e: Expr, own: TypeExpr | null, path: readonly string[]): TypeExpr | null {
    if (isEmptyBraces(e)) return usedAs(path, fragment, e) ?? own;
    if (e.kind !== "RecordLit" || own?.kind !== "TypeRecord") return own;
    const fields = own.fields.map((f) => {
      const value = e.fields.find((given) => given.name === f.name)?.value;
      const type = value && readAt(value, f.type, [...path, f.name]);
      return type ? { ...f, type } : f;
    });
    return { ...own, fields };
  }
}

function usedAs(path: readonly string[], fragment: Expr, { pos }: EmptyBraces): TypeExpr | null {
  const members = membersCalledOn(path, fragment);
  const [only, ...others] = (["Map", "Set"] as const).filter((receiver) =>
    members.every((m) => hasMember(receiver, m)),
  );
  if (members.length === 0 || only === undefined || others.length > 0) return null;
  const open: TypeExpr = { kind: "TypeRef", name: "?", pos };
  return container(only, only === "Map" ? [open, open] : [open], pos);
}

/** The members `fragment` reads off the part of its accumulator that `$1.<path>` is. */
function membersCalledOn(path: readonly string[], fragment: Expr): readonly string[] {
  const isPart = (e: Expr): boolean => {
    let at = e;
    for (const step of [...path].reverse()) {
      if (at.kind !== "FieldAccess" || at.field !== step) return false;
      at = at.base;
    }
    return at.kind === "Ref" && at.name === "$1";
  };
  // Another method's fragment inside this one binds a `$1` of its own.
  const rebound = new Set<Expr>();
  walkExpr(fragment, (e) => {
    const inner = e.kind === "MethodCall" && fragmentArgument(e.method);
    if (inner) walkExpr(e.args[inner.index], (within) => rebound.add(within));
  });
  const members: string[] = [];
  walkExpr(fragment, (e) => {
    if (rebound.has(e)) return;
    const on =
      e.kind === "MethodCall"
        ? { base: e.receiver, member: e.method }
        : e.kind === "FieldAccess"
          ? { base: e.base, member: e.field }
          : null;
    if (on && !UNIVERSAL_MEMBERS.has(on.member) && isPart(on.base)) members.push(on.member);
  });
  return members;
}
