import {
  asJoined,
  assignable,
  asWritten,
  isOpaque,
  isUndecided,
  joinedTypes,
  paramSubstitution,
  recordFieldType,
  refinementsOf,
  substituteType,
  unaliasType,
  unknownType,
  type WrittenVariant,
  writtenVariants,
} from "../assignable.ts";
import { type Expr, isIntLiteral, type Pos, type TypeExpr } from "../ast.ts";
import { QUALIFIED_BUILTIN_CALLS, qualifiedMember, RUN_REDUCER } from "../builtin-calls.ts";
import { hasTagKeys, sameJson } from "../json-shape.ts";
import { qualifierType } from "../parse-reading.ts";
import { hasMember, isOwnMember } from "../stdlib-members.ts";
import {
  BUILTIN_UNION_PAYLOADS,
  FILE_FIELDS,
  OPAQUE_HANDLES,
  type PrimName,
  refType,
} from "../stdlib-types.ts";
import { fieldAtKey, getOrResultType, indexStep, unwrappedType } from "./against.ts";
import { readsCapitalisedName } from "./capitalised-names.ts";
import { type Ctx, isBuiltinCall, type SymbolTable } from "./context.ts";
import { binOpResult, letInScope } from "./expr.ts";
import { fnResultType } from "./fn.ts";
import { fragmentCallResult } from "./fragment-result.ts";
import {
  classifyMember,
  memberReceivers,
  receiverBeside,
  receiverHolding,
  unionMemberReceiver,
} from "./members.ts";
import { armScope, matchedType } from "./patterns.ts";
import { asksRunning } from "./running.ts";
import { RESERVED_SLOT_NAMES } from "./slot.ts";

export const KNOWN_TOKEN_GROUPS: ReadonlySet<string> = new Set([
  "colors",
  "spacing",
  "radius",
  "shadow",
  "typography",
  "breakpoints",
]);

/** Whether a value of the primitive has fields of its own to read, as a record does. */
export function hasFields(primName: PrimName): boolean {
  return primName === "File";
}

export function primFieldType(primName: PrimName, field: string): TypeExpr | null {
  return hasFields(primName) ? recordFieldType(FILE_FIELDS, field) : null;
}

export const prim = (name: PrimName, pos: Pos): TypeExpr => ({ kind: "TypePrim", name, pos });

export const container = (
  name: string,
  args: TypeExpr[],
  pos: Pos,
): Extract<TypeExpr, { kind: "TypeApp" }> => ({
  kind: "TypeApp",
  name,
  args,
  pos,
});

/** True when `t` is a number — the operand family arithmetic is defined on. */
export function isNumeric(t: TypeExpr | null, sym: SymbolTable): boolean {
  const u = unaliasType(t, sym);
  return u?.kind === "TypePrim" && (u.name === "Int" || u.name === "Float");
}

/** True when `t` resolved to a concrete shape, so a mismatch against it is real. */
export function isKnown(t: TypeExpr | null, sym: SymbolTable): boolean {
  return t !== null && !isOpaque(t, sym);
}

/** How a resolved type is named in a diagnostic. */
export function typeName(t: TypeExpr | null, sym: SymbolTable): string {
  const u = unaliasType(t, sym);
  if (!u) return "unknown";
  if (u.kind === "TypePrim") return u.name;
  if (u.kind === "TypeApp") return u.name;
  if (u.kind === "TypeRecord") return "record";
  return "unknown";
}

export function isPrimNamed(t: TypeExpr | null, sym: SymbolTable, name: PrimName): boolean {
  const u = unaliasType(t, sym);
  return u?.kind === "TypePrim" && u.name === name;
}

/** Through an alias or a `nominal` too: one answer for both halves of E0204, the operators and rendering. */
export function isEffectId(t: TypeExpr | null, sym: SymbolTable): boolean {
  return isPrimNamed(t, sym, "EffectId");
}

/** The opaque handle `t` is, through an alias or a `nominal` too, which E0204 refuses to render. */
export function opaqueHandleOf(t: TypeExpr | null, sym: SymbolTable): PrimName | undefined {
  const u = unaliasType(t, sym);
  return u?.kind === "TypePrim" && OPAQUE_HANDLES.has(u.name) ? u.name : undefined;
}

const METHOD_RESULT: ReadonlyMap<string, PrimName> = new Map<string, PrimName>([
  ["show", "Text"],
  ["to-int", "Int"],
  ["to-float", "Float"],
  ["floor", "Int"],
  ["ceil", "Int"],
  ["round", "Int"],
  ["sqrt", "Float"],
  ["log", "Float"],
  ["exp", "Float"],
  ["to-ms", "Int"],
]);

const CALL_RESULT: ReadonlyMap<string, PrimName> = new Map<string, PrimName>([
  ["now", "Time"],
  ["random", "Float"],
  ["fmt", "Text"],
  ["file-url", "Text"],
  ["prefers-dark", "Bool"],
  ["EffectId.none", "EffectId"],
]);

export function arithmeticResult(
  op: string,
  lt: TypeExpr | null,
  rt: TypeExpr | null,
  sym: SymbolTable,
  pos: Pos,
): TypeExpr {
  if (op === "/") return prim("Float", pos);
  const float = isPrimNamed(lt, sym, "Float") || isPrimNamed(rt, sym, "Float");
  return prim(float ? "Float" : "Int", pos);
}

export function freshResultType(qualifier: string, pos: Pos, sym: SymbolTable): TypeExpr | null {
  const named = qualifierType(qualifier, pos, sym);
  if (named === null) return null;
  return assignable(prim("Text", pos), named, sym) ? named : null;
}

export function receiverMemberResult(
  recv: TypeExpr | null,
  member: string,
  argCount: number,
  sym: SymbolTable,
  pos: Pos,
): TypeExpr | null {
  const t = unaliasType(recv, sym);
  if (!t) return null;
  if (t.kind === "TypeUnion") return unionMemberResult(recv ?? t, member, argCount, sym, pos);
  const receivers = memberReceivers(recv, t, sym);
  if (receivers === null || !receivers.some((r) => hasMember(r, member))) return null;

  const int = () => prim("Int", pos);
  const bool = () => prim("Bool", pos);
  const text = () => prim("Text", pos);
  const list = (of: TypeExpr) => container("List", [of], pos);
  const option = (of: TypeExpr) => container("Option", [of], pos);

  if (t.kind === "TypePrim" && t.name === "Text") {
    if (!isOwnMember("Text", member)) return null;
    switch (member) {
      case "length":
        return int();
      case "is-empty":
      case "starts-with":
      case "ends-with":
      case "contains":
        return bool();
      case "upper":
      case "lower":
      case "trim":
      case "replace":
      case "slice":
      case "url-encode":
        return text();
      case "split":
        return list(text());
      case "parse-int":
        return option(int());
      case "parse-float":
        return option(prim("Float", pos));
      default:
        return unlisted(member);
    }
  }

  if (t.kind === "TypePrim" && t.name === "Time") {
    if (!isOwnMember("Time", member)) return null;
    switch (member) {
      case "plus":
      case "minus":
        return prim("Time", pos);
      case "diff":
        return refType("Duration");
      case "format":
        return text();
      case "to-ms":
        return int();
      default:
        return unlisted(member);
    }
  }

  if (t.kind !== "TypeApp") return null;

  const a0 = t.args[0] ?? null;
  const a1 = t.args[1] ?? null;
  // The receiver alone does not decide these; `fragmentCallResult` answers them.
  const byArgument = null;

  switch (t.name) {
    case "Map":
      if (!isOwnMember("Map", member)) return null;
      switch (member) {
        case "size":
          return int();
        case "is-empty":
        case "has":
          return bool();
        case "keys":
          return a0 && list(a0);
        case "values":
          return a1 && list(a1);
        case "entries":
          return a0 && a1 ? list(container("Tuple", [a0, a1], pos)) : null;
        case "get":
          return argCount === 1 && a1 ? option(a1) : null;
        case "get-or":
          return getOrResultType(t, argCount);
        case "insert":
        case "remove":
        case "update":
        case "merge":
        case "filter":
          return t;
        case "map":
          return byArgument;
        default:
          return unlisted(member);
      }
    case "Set":
      if (!isOwnMember("Set", member)) return null;
      switch (member) {
        case "size":
          return int();
        case "is-empty":
        case "has":
          return bool();
        case "add":
        case "remove":
        case "toggle":
        case "union":
        case "intersect":
        case "diff":
        case "filter":
          return t;
        case "to-list":
          return a0 && list(a0);
        default:
          return unlisted(member);
      }
    case "List":
      if (!isOwnMember("List", member)) return null;
      switch (member) {
        case "length":
          return int();
        case "is-empty":
        case "contains":
          return bool();
        case "get":
          return argCount === 1 && a0 ? option(a0) : null;
        case "head":
        case "last":
        case "find":
          return a0 && option(a0);
        case "tail":
        case "push":
        case "prepend":
        case "concat":
        case "slice":
        case "reverse":
        case "sort":
        case "sort-by":
        case "unique":
        case "filter":
          return t;
        case "join":
          return text();
        case "chunk":
          return list(t);
        case "to-set":
          return a0 && container("Set", [a0], pos);
        case "map":
        case "fold":
        case "zip":
        case "to-map":
        case "group-by":
          return byArgument;
        default:
          return unlisted(member);
      }
    case "Option":
      if (!isOwnMember("Option", member)) return null;
      switch (member) {
        case "is-some":
        case "is-none":
          return bool();
        case "get":
          return argCount === 0 ? unwrappedType(t, sym) : null;
        case "get-or":
          return getOrResultType(t, argCount);
        case "filter":
        case "or":
          return t;
        case "to-list":
          return a0 && list(a0);
        case "map":
        case "flat-map":
          return byArgument;
        default:
          return unlisted(member);
      }
    case "Result":
      if (!isOwnMember("Result", member)) return null;
      switch (member) {
        case "is-ok":
        case "is-err":
          return bool();
        case "get":
          return argCount === 0 ? unwrappedType(t, sym) : null;
        case "get-err":
          return argCount === 0 ? a1 : null;
        case "get-or":
          return getOrResultType(t, argCount);
        case "or":
          return t;
        case "to-option":
          return a0 && option(a0);
        case "map":
        case "map-err":
        case "flat-map":
          return byArgument;
        default:
          return unlisted(member);
      }
    default:
      return null;
  }
}

function unlisted(_member: never): null {
  return null;
}

/**
 * A member's result on a program's own union, typed as on the `Option` or `Result` that has the
 * member. `filter` and `or` hand back the receiver or a value of its type, so their result is the
 * union itself.
 */
function unionMemberResult(
  union: TypeExpr,
  member: string,
  argCount: number,
  sym: SymbolTable,
  pos: Pos,
): TypeExpr | null {
  const read = unionMemberReceiver(union, member, sym);
  if (read === null) return null;
  const result = receiverMemberResult(read, member, argCount, sym, pos);
  return result !== null && (member === "filter" || member === "or") ? union : result;
}

/** Best-effort static type of an expression; `null` = undecidable / dynamic. */
export function inferType(e: Expr, sym: SymbolTable, ctx: Ctx): TypeExpr | null {
  switch (e.kind) {
    case "Num":
      return prim(isIntLiteral(e) ? "Int" : "Float", e.pos);
    case "Str":
      return { kind: "TypePrim", name: "Text", pos: e.pos };
    case "Bool":
      return { kind: "TypePrim", name: "Bool", pos: e.pos };
    case "Unit":
      return prim("Unit", e.pos);
    case "Ref": {
      const bound = ctx.localTypes.get(e.name);
      if (bound) return bound;
      // A local whose type is undecided still hides the slot of its name.
      if (ctx.localBinds.has(e.name)) return null;
      // The slot table first: a program's own `slot route` is E0115, and its
      // reads keep the slot's type rather than drawing a second report.
      return sym.slots.get(e.name)?.type ?? (e.name === "route" ? refType("Route") : null);
    }
    case "FieldAccess": {
      if (asksRunning(e, sym, ctx)) return prim("Bool", e.pos);
      const inferred = inferType(e.base, sym, ctx);
      const base = unaliasType(inferred, sym);
      if (base?.kind === "TypeRecord") {
        const field = recordFieldType(base, e.field);
        if (field) return field;
      }
      if (base?.kind === "TypePrim") {
        const field = primFieldType(base.name, e.field);
        if (field) return field;
      }
      return (
        numberMemberResult(inferred, e.field, [], sym, ctx, e.pos) ??
        receiverMemberResult(base, e.field, 0, sym, e.pos) ??
        (isReported(e.base, sym, ctx) ? null : fixedMemberResult(inferred, e.field, sym, e.pos))
      );
    }
    case "Index": {
      const step = indexStep(inferType(e.base, sym, ctx), sym);
      if (step.kind === "place") return step.type;
      return step.kind === "no-place" ? (fieldAtKey(step.base, e.index)?.type ?? null) : null;
    }
    case "MethodCall": {
      if (asksRunning(e, sym, ctx)) return prim("Bool", e.pos);
      if (e.method === "copy") return inferType(e.receiver, sym, ctx);
      if (e.method === RUN_REDUCER && ctx.runReducerScope && isBuiltinCall(e.method, sym)) {
        return runReducerState(sym, e.pos);
      }
      const receiver = inferType(e.receiver, sym, ctx);
      const recv = receiverBeside(receiver, e, sym, ctx);
      const decided =
        numberMemberResult(recv, e.method, e.args, sym, ctx, e.pos) ??
        fragmentCallResult(recv, e, sym, ctx) ??
        receiverMemberResult(
          receiverHolding(receiver, recv, e, sym, ctx),
          e.method,
          e.args.length,
          sym,
          e.pos,
        );
      if (decided !== null || isReported(e.receiver, sym, ctx)) return decided;
      return fixedMemberResult(recv, e.method, sym, e.pos);
    }
    case "RecordLit":
      return {
        kind: "TypeRecord",
        fields: e.fields.map((f) => ({
          name: f.name,
          type: inferType(f.value, sym, ctx) ?? unknownType(f.value.pos),
          pos: f.pos ?? f.value.pos,
        })),
        pos: e.pos,
      };
    case "ListLit": {
      const elem = commonType(
        e.items.map((it) => inferType(it, sym, ctx)),
        sym,
      );
      return container(e.asSet ? "Set" : "List", [elem ?? unknownType(e.pos)], e.pos);
    }
    case "TupleLit":
      return container(
        "Tuple",
        e.items.map((it) => inferType(it, sym, ctx) ?? unknownType(it.pos)),
        e.pos,
      );
    case "MapLit": {
      if (e.entries.length === 0) return null;
      const k = commonType(
        e.entries.map((ent) => inferType(ent.key, sym, ctx)),
        sym,
      );
      const v = commonType(
        e.entries.map((ent) => inferType(ent.value, sym, ctx)),
        sym,
      );
      return container("Map", [k ?? unknownType(e.pos), v ?? unknownType(e.pos)], e.pos);
    }
    case "Variant": {
      if (readsCapitalisedName(e, sym, ctx)) return null;
      // A payload count no declaring union gives leaves the type undecided; `checkExpr` reports it.
      if (!payloadCounts(e.name, sym).includes(e.payload.length)) return null;
      const payloads = e.payload.map((p) => inferType(p, sym, ctx) ?? unknownType(e.pos));
      const builtin = builtinTagType(e.name, payloads[0] ?? unknownType(e.pos), e.pos);
      if (builtin === null) return ownTagType(e.name, payloads, sym, e.pos);
      if (!sym.unionsByTag.has(e.name)) return builtin;
      // A union of the program's own declares the tag too, so the value is as much that union's:
      // it keeps the built-in type's members, and lands in a union whose variant holds it.
      return asWritten(builtin, [{ tag: e.name, payloads }]);
    }
    case "BinOp":
      return binOpResult(e, sym, ctx);
    case "UnaryOp": {
      if (e.op === "!") return prim("Bool", e.pos);
      const rt = inferType(e.rhs, sym, ctx);
      return isNumeric(rt, sym) ? rt : null;
    }
    case "IfExpr": {
      return commonType([inferType(e.consequent, sym, ctx), inferType(e.alternate, sym, ctx)], sym);
    }
    case "MatchExpr": {
      const scrutType = matchedType(inferType(e.scrutinee, sym, ctx), e.arms, sym);
      return commonType(
        e.arms.map((arm) => inferType(arm.body, sym, armScope(arm, scrutType, sym, ctx))),
        sym,
      );
    }
    case "LetIn":
      // The body is the value, read with the name bound.
      return inferType(e.body, sym, letInScope(e, sym, ctx));
    case "EmitExpr":
      return prim("EffectId", e.pos);
    case "Wildcard":
      // `<any-id>` matches whatever value is there, so only a `<slots.X>` has a type, and only
      // where the test compares it as a whole value.
      if (e.wild !== "slot" || !ctx.reducerExpect || ctx.misplacedWildcard?.(e)) return null;
      return sym.slots.get(e.slot)?.type ?? (e.slot === "route" ? refType("Route") : null);
    case "Call": {
      const builtin = isBuiltinCall(e.callee, sym);
      if (builtin && e.callee === RUN_REDUCER && ctx.runReducerScope) {
        return runReducerState(sym, e.pos);
      }
      const fixed = builtin ? CALL_RESULT.get(e.callee) : undefined;
      if (fixed) return prim(fixed, e.pos);
      const dot = e.callee.indexOf(".");
      const qualifier = dot > 0 ? e.callee.slice(0, dot) : null;
      const member = qualifiedMember(e.callee);
      if (member === "show") return prim("Text", e.pos);
      if (qualifier !== null && member === "parse") {
        const named = qualifierType(qualifier, e.pos, sym);
        return named === null ? null : container("Option", [named], e.pos);
      }
      if (qualifier !== null && member === "from-json") {
        const named = qualifierType(qualifier, e.pos, sym);
        return named === null ? null : container("Result", [named, prim("Text", e.pos)], e.pos);
      }
      if (qualifier === "Duration") return { kind: "TypeRef", name: "Duration", pos: e.pos };
      if (qualifier === "Decoder" && QUALIFIED_BUILTIN_CALLS.has(e.callee)) {
        return { kind: "TypeRef", name: "Decoder", pos: e.pos };
      }
      if (qualifier === "Bytes") return prim("Bytes", e.pos);
      if (qualifier !== null && member === "fresh") return freshResultType(qualifier, e.pos, sym);
      return fnResultType(e.callee, sym);
    }
    default:
      return null;
  }
}

// A tag one union declares, the program's or the standard library's, is a value of that union. A
// tag two or more unions declare is a value of the union of that variant alone, carrying the
// payloads written, which lands in each union whose variant holds it.
function ownTagType(
  tag: string,
  payloads: readonly TypeExpr[],
  sym: SymbolTable,
  pos: Pos,
): TypeExpr | null {
  const unions = sym.unionsByTag.get(tag) ?? [];
  const [union] = unions;
  if (union === undefined) return null;
  if (unions.length > 1) {
    const variant = { name: tag, payloads: [...payloads], pos };
    return asWritten({ kind: "TypeUnion", variants: [variant], pos }, [{ tag, payloads }]);
  }
  if (union.kind !== "TypeApp") return { ...union, pos };
  return appliedTo(union, [{ tag, payloads }], sym, pos);
}

/**
 * The generic `union`, which declares each tag `written`, applied to what their payloads make its
 * parameters; a parameter they leave open, or read as types that do not join, is `?`.
 */
export function appliedTo(
  union: TypeExpr & { kind: "TypeApp" },
  written: readonly WrittenVariant[],
  sym: SymbolTable,
  pos: Pos,
): TypeExpr | null {
  const def = sym.types.get(union.name);
  if (def?.body.kind !== "TypeUnion") return null;
  const { variants } = def.body;
  const params = new Set(def.params);
  const bound = new Map<string, TypeExpr | null>();
  for (const { tag, payloads } of written) {
    const variant = variants.find((v) => v.name === tag);
    for (const [i, declared] of (variant?.payloads ?? []).entries()) {
      bindParams(declared, payloads[i] ?? null, params, bound, sym);
    }
  }
  return container(
    def.name,
    def.params.map((p) => bound.get(p) ?? unknownType(pos)),
    pos,
  );
}

/**
 * How many payloads the unions that declare `tag` give its variant, `Option` and `Result` among
 * them, each count once, fewest first.
 */
export function payloadCounts(tag: string, sym: SymbolTable): number[] {
  const counts = new Set<number>();
  for (const payloadAt of BUILTIN_UNION_PAYLOADS.values()) {
    const at = payloadAt.get(tag);
    if (at !== undefined) counts.add(at === null ? 0 : 1);
  }
  for (const union of sym.unionsByTag.get(tag) ?? []) {
    const u = unaliasType(union, sym);
    const variant = u?.kind === "TypeUnion" ? u.variants.find((v) => v.name === tag) : undefined;
    if (variant !== undefined) counts.add(variant.payloads.length);
  }
  return [...counts].sort((a, b) => a - b);
}

// Each parameter of `params` that `declared` places is what `actual` holds there. Two readings of
// one parameter join as an `if`'s branches do, and readings that do not join leave it open (`null`
// joins nothing), whatever a later reading holds.
function bindParams(
  declared: TypeExpr,
  actual: TypeExpr | null,
  params: ReadonlySet<string>,
  bound: Map<string, TypeExpr | null>,
  sym: SymbolTable,
): void {
  if (actual === null) return;
  const d = throughAliases(declared, params, sym);
  switch (d.kind) {
    case "TypeRef": {
      if (!params.has(d.name)) return;
      const before = bound.get(d.name);
      bound.set(d.name, before === undefined ? actual : commonType([before, actual], sym));
      return;
    }
    case "TypeApp": {
      const a = throughAliases(actual, NO_PARAMS, sym);
      if (a.kind !== "TypeApp" || a.name !== d.name) return;
      for (const [i, arg] of d.args.entries()) {
        bindParams(arg, a.args[i] ?? null, params, bound, sym);
      }
      return;
    }
    case "TypeRecord": {
      const a = unaliasType(actual, sym);
      if (a?.kind !== "TypeRecord") return;
      for (const f of d.fields) {
        bindParams(f.type, recordFieldType(a, f.name), params, bound, sym);
      }
      return;
    }
    default:
      return;
  }
}

const NO_PARAMS: ReadonlySet<string> = new Set();

// `t` past the aliases it names, as far as a union, a `nominal` or a type that names no definition:
// a union and a `nominal` are types of their own, and `params` are the parameters being bound.
function throughAliases(t: TypeExpr, params: ReadonlySet<string>, sym: SymbolTable): TypeExpr {
  const seen = new Set<string>();
  let cur = t;
  while ((cur.kind === "TypeRef" || cur.kind === "TypeApp") && !params.has(cur.name)) {
    const def = sym.types.get(cur.name);
    if (def === undefined || seen.has(cur.name)) return cur;
    if (def.body.kind === "TypeUnion" || def.body.kind === "TypeNominal") return cur;
    seen.add(cur.name);
    cur =
      cur.kind === "TypeRef"
        ? def.body
        : substituteType(def.body, paramSubstitution(def.params, cur.args));
  }
  return cur;
}

/**
 * Whether `e` names nothing, or reads a member of something that has none of it, and is reported for
 * it. Its type is not known for another reason than an undecided one's: the value meant in its place
 * may be a record with a field of the name a member has.
 */
export function isReported(e: Expr, sym: SymbolTable, ctx: Ctx): boolean {
  switch (e.kind) {
    case "Ref":
      return ctx.localBinds.has(e.name)
        ? (ctx.reportedBinds?.has(e.name) ?? false)
        : inferType(e, sym, ctx) === null;
    case "Variant":
      return e.payload.length === 0 && inferType(e, sym, ctx) === null;
    case "FieldAccess":
    case "MethodCall": {
      if (asksRunning(e, sym, ctx)) return false;
      const [base, member] = e.kind === "FieldAccess" ? [e.base, e.field] : [e.receiver, e.method];
      return (
        isReported(base, sym, ctx) ||
        classifyMember(inferType(base, sym, ctx), member, sym) === "unknown"
      );
    }
    default:
      return sym.apart.has(e);
  }
}

/**
 * A member's result where it is the same whatever has the member (`n.show`, `f.to-int`), and so
 * where the receiver's type is undecided too: the runtime reads the member there by its name.
 */
function fixedMemberResult(
  recv: TypeExpr | null,
  member: string,
  sym: SymbolTable,
  pos: Pos,
): TypeExpr | null {
  const fixed = METHOD_RESULT.get(member);
  if (fixed === undefined || classifyMember(recv, member, sym) === "unknown") return null;
  return prim(fixed, pos);
}

const NUMBER_KEEPING: ReadonlySet<string> = new Set(["abs", "neg"]);
const NUMBER_JOINING: ReadonlyMap<string, number> = new Map([
  ["min", 1],
  ["max", 1],
  ["clamp", 2],
]);

// `abs` and `neg` keep the receiver's type. `min`, `max` and `clamp` answer one of the numbers they
// are given, so a Float among them makes the answer a Float, and otherwise an argument whose type is
// undecided leaves an Int's answer undecided. `pow` answers a Float as `/` does: `2.pow(-1)` is 0.5.
function numberMemberResult(
  recv: TypeExpr | null,
  member: string,
  args: readonly Expr[],
  sym: SymbolTable,
  ctx: Ctx,
  pos: Pos,
): TypeExpr | null {
  const t = unaliasType(recv, sym);
  const raised = member === "pow" && args.length === 1;
  // No other receiver has a `pow`, so an undecided one's answers what a number's does.
  if (t === null || isUndecided(t)) return raised ? prim("Float", pos) : null;
  if (t.kind !== "TypePrim" || (t.name !== "Int" && t.name !== "Float")) return null;
  if (raised) return prim("Float", pos);
  if (NUMBER_KEEPING.has(member)) return keptNumberType(recv, t.name, sym, pos);
  if (NUMBER_JOINING.get(member) !== args.length) return null;
  if (t.name === "Float") return prim("Float", pos);
  const given = args.map((a) => inferType(a, sym, ctx));
  if (given.some((a) => isPrimNamed(a, sym, "Float"))) return prim("Float", pos);
  return given.every((a) => isPrimNamed(a, sym, "Int")) ? prim("Int", pos) : null;
}

// A `nominal` receiver keeps its name, as it does under `-`. A `where` need not hold of the answer
// (`neg` breaks `positive`), so a receiver with one answers the bare number.
function keptNumberType(
  recv: TypeExpr | null,
  number: "Int" | "Float",
  sym: SymbolTable,
  pos: Pos,
): TypeExpr {
  if (recv === null || refinementsOf(recv, sym).length > 0) return prim(number, pos);
  return nominalNamed(recv, sym, pos) ?? prim(number, pos);
}

/** The `nominal` type `t` names, through the aliases it passes on the way. */
function nominalNamed(t: TypeExpr, sym: SymbolTable, pos: Pos): TypeExpr | null {
  const seen = new Set<string>();
  let cur = t;
  while (cur.kind === "TypeRef" && !seen.has(cur.name)) {
    const def = sym.types.get(cur.name);
    if (def === undefined) return null;
    if (def.body.kind === "TypeNominal") return { kind: "TypeRef", name: cur.name, pos };
    seen.add(cur.name);
    cur = def.body;
  }
  return null;
}

function builtinTagType(tag: string, inner: TypeExpr, pos: Pos): TypeExpr | null {
  if (tag === "Some") return container("Option", [inner], pos);
  if (tag === "None") return container("Option", [unknownType(pos)], pos);
  if (tag === "Ok") return container("Result", [inner, unknownType(pos)], pos);
  if (tag === "Err") return container("Result", [unknownType(pos), inner], pos);
  return null;
}

export function runReducerState(sym: SymbolTable, pos: Pos): TypeExpr {
  const declared = [...sym.slots.values()].map((s) => ({ name: s.name, type: s.type, pos: s.pos }));
  // The runtime's own `route` slot is in the state too, typed as it is everywhere else.
  const reserved = [...RESERVED_SLOT_NAMES.keys()]
    .filter((name) => !sym.slots.has(name))
    .map((name) => ({
      name,
      type: name === "route" ? refType("Route") : unknownType(pos),
      pos,
    }));
  const slots: TypeExpr = { kind: "TypeRecord", fields: [...declared, ...reserved], pos };
  return { kind: "TypeRecord", fields: [{ name: "slots", type: slots, pos }], pos };
}

/**
 * The type each of `types` is read as where one value is any of theirs, or `null` where they share
 * none or one of them is undecided.
 */
export function commonType(types: (TypeExpr | null)[], sym: SymbolTable): TypeExpr | null {
  const common = sharedType(types, sym);
  return common === null || common === "none" ? null : noteJoin(common, types, sym);
}

/** Where a type shares none with the ones before it, and what those share. */
export type Apart = { readonly at: number; readonly before: TypeExpr };

/** The first of `types` apart from the others, or null where they all share one or it is undecided. */
export function firstApart(types: readonly (TypeExpr | null)[], sym: SymbolTable): Apart | null {
  if (sharedType(types, sym) !== "none") return null;
  let [shares, apart] = [1, types.length];
  while (apart - shares > 1) {
    const mid = (shares + apart) >> 1;
    if (sharedType(types.slice(0, mid), sym) === "none") apart = mid;
    else shares = mid;
  }
  const before = commonType(types.slice(0, shares), sym);
  return before === null ? null : { at: shares, before };
}

/**
 * `common`, the type a value of one of `types` is read as. Types alike but for the `tag=` of a union
 * in them read as one, and JSON still writes their values in different forms, so it says which.
 */
function noteJoin(
  common: TypeExpr,
  types: readonly (TypeExpr | null)[],
  sym: SymbolTable,
): TypeExpr {
  if (!hasTagKeys(sym)) return common;
  const joined = types.flatMap((t) => (t && joinedTypes(t)) ?? []);
  const [a = common, b] = joined;
  const other =
    b ?? types.find((t) => t && !writtenVariants(t) && !sameJson(common, t, sym)) ?? undefined;
  if (other === undefined) return common;
  const written = writtenVariants(common);
  const own = written ? asWritten({ ...common }, written) : { ...common };
  return asJoined(own, [a, other]);
}

/** The type every value of `types` is read as: `"none"` where there is none, null where undecided. */
function sharedType(
  types: readonly (TypeExpr | null)[],
  sym: SymbolTable,
): TypeExpr | "none" | null {
  const [first, ...others] = types;
  if (!first || others.some((t) => t === null)) return null;
  if (others.length === 0) return first;
  // An undecided `?` relates to anything, so a hole the first leaves open is filled from the one
  // that decides it, whichever comes first, and the others meet what that makes of it.
  const filled = others.reduce<TypeExpr>((acc, t) => (t ? fillHoles(acc, t) : acc), first);
  if (types.every((t) => t && assignable(t, filled, sym) && assignable(filled, t, sym))) {
    return keepWritten(filled, types);
  }
  if (!types.every((t) => isKnown(t, sym))) return null;
  const held = holdingType(types, sym);
  if (held === "open") return null;
  const common =
    held ??
    sharedBase(types, filled, sym) ??
    numericJoin(types, sym, first.pos) ??
    writtenJoin(types, sym, first.pos);
  if (common !== null) return keepWritten(common, types);
  const joined = partsJoin(types, sym);
  return joined === "none" && oneHoldsAll(types, sym) ? null : joined;
}

/** The type of records of the same fields, or of containers of one kind, whose parts share types. */
function partsJoin(
  types: readonly (TypeExpr | null)[],
  sym: SymbolTable,
): TypeExpr | "none" | null {
  const [first] = types;
  const parts = types.map(writtenParts);
  const names = [...(parts[0]?.keys() ?? [])];
  const alike = parts.every((p) => p?.size === names.length && names.every((name) => p.has(name)));
  if (!first || names.length === 0 || !alike) return "none";
  const shared = new Map<string, TypeExpr>();
  for (const name of names) {
    const type = sharedType(
      parts.map((p) => p?.get(name) ?? null),
      sym,
    );
    if (type === null || type === "none") return type;
    shared.set(name, type);
  }
  const at = (name: string, was: TypeExpr): TypeExpr => shared.get(name) ?? was;
  if (first.kind === "TypeRecord") {
    return { ...first, fields: first.fields.map((f) => ({ ...f, type: at(f.name, f.type) })) };
  }
  if (first.kind !== "TypeApp") return "none";
  return { ...first, args: first.args.map((a, i) => at(`${first.name} ${i}`, a)) };
}

/** What a record or an applied type is made of, each part by where it stands. */
function writtenParts(t: TypeExpr | null): ReadonlyMap<string, TypeExpr> | undefined {
  if (t?.kind === "TypeRecord") return new Map(t.fields.map((f) => [f.name, f.type]));
  if (t?.kind === "TypeApp") return new Map(t.args.map((a, i) => [`${t.name} ${i}`, a]));
  return undefined;
}

/** Whether a value of each of `types` goes where one of them is declared. */
function oneHoldsAll(types: readonly (TypeExpr | null)[], sym: SymbolTable): boolean {
  const widest = types.reduce((held, t) => (t && held && assignable(held, t, sym) ? t : held));
  return types.every((t) => t && widest && assignable(t, widest, sym));
}

/** `a` with each `?` that `b` decides at the same place taken from `b`. */
function fillHoles(a: TypeExpr, b: TypeExpr): TypeExpr {
  if (isUndecided(a)) return b;
  if (a.kind === "TypeApp" && b.kind === "TypeApp" && a.name === b.name) {
    const args = a.args.map((x, i) => fillHoles(x, b.args[i] ?? x));
    return args.every((x, i) => x === a.args[i]) ? a : { ...a, args };
  }
  if (a.kind === "TypeRecord" && b.kind === "TypeRecord") {
    const fields = a.fields.map((f) => {
      const there = recordFieldType(b, f.name);
      const type = there === null ? f.type : fillHoles(f.type, there);
      return type === f.type ? f : { ...f, type };
    });
    return fields.every((f, i) => f === a.fields[i]) ? a : { ...a, fields };
  }
  return a;
}

// An `Int` widens to a `Float`, so an `Int` beside a `Float` is a `Float`, as `1 + 1.5` is.
function numericJoin(
  types: readonly (TypeExpr | null)[],
  sym: SymbolTable,
  pos: Pos,
): TypeExpr | null {
  const numeric = types.every((t) => isNumeric(t, sym));
  return numeric && types.some((t) => isPrimNamed(t, sym, "Float")) ? prim("Float", pos) : null;
}

/** The program's unions that have a variant for each of `written`, each applied to their payloads. */
export function unionsDeclaring(
  written: readonly WrittenVariant[],
  sym: SymbolTable,
): readonly TypeExpr[] {
  const [first] = written;
  return ((first && sym.unionsByTag.get(first.tag)) ?? []).flatMap((union) => {
    const type = union.kind === "TypeApp" ? appliedTo(union, written, sym, union.pos) : union;
    const shape = unaliasType(type, sym);
    if (type === null || shape?.kind !== "TypeUnion") return [];
    const declares = ({ tag, payloads }: WrittenVariant): boolean =>
      shape.variants.some((v) => v.name === tag && v.payloads.length === payloads.length);
    return written.every(declares) ? [type] : [];
  });
}

/** Tags that several unions declare are, together, a value of each union that holds them all. */
function writtenJoin(
  types: readonly (TypeExpr | null)[],
  sym: SymbolTable,
  pos: Pos,
): TypeExpr | null {
  const each = types.map(writtenVariants);
  if (!each.every((w) => w !== undefined)) return null;
  const written = each.flat();
  const holds = (union: TypeExpr): boolean => types.every((t) => assignable(t, union, sym));
  if (!unionsDeclaring(written, sym).some(holds)) return null;
  const payloads = new Map<string, TypeExpr[]>();
  for (const w of written) {
    const before = payloads.get(w.tag);
    payloads.set(
      w.tag,
      w.payloads.map((p, i) => commonType([before?.[i] ?? p, p], sym) ?? unknownType(pos)),
    );
  }
  const variants = [...payloads].map(([name, held]) => ({ name, payloads: held, pos }));
  return { kind: "TypeUnion", variants, pos };
}

/**
 * `common`, the type of a value that is one of `types`' values, read also as the variants each of
 * them may have been written as, there and at each place inside it. A place where one of them was
 * written as no variant, or where a `null` leaves that unknown, is read as its own type alone. A `?`
 * tells nothing of the value there, so the others decide.
 */
export function keepWritten(
  common: TypeExpr,
  types: readonly (TypeExpr | null | undefined)[],
): TypeExpr {
  const decided = types.filter((t) => !t || !isUndecided(t));
  if (decided.length === 0) return common;
  const held = keepWrittenWithin(common, decided);
  const each = decided.map((t) => writtenVariants(t ?? null));
  if (each.every((w) => w !== undefined)) return asWritten({ ...held }, [...new Set(each.flat())]);
  return writtenVariants(held) === undefined ? held : { ...held };
}

function keepWrittenWithin(
  common: TypeExpr,
  types: readonly (TypeExpr | null | undefined)[],
): TypeExpr {
  if (common.kind === "TypeApp") {
    const args = common.args.map((arg, i) =>
      keepWritten(
        arg,
        types.map((t) => (t?.kind === "TypeApp" && t.name === common.name ? t.args[i] : null)),
      ),
    );
    return args.every((arg, i) => arg === common.args[i]) ? common : { ...common, args };
  }
  if (common.kind === "TypeRecord") {
    const fields = common.fields.map((f) => {
      const there = types.map((t) =>
        t?.kind === "TypeRecord" ? recordFieldType(t, f.name) : null,
      );
      const type = keepWritten(f.type, there);
      return type === f.type ? f : { ...f, type };
    });
    return fields.every((f, i) => f === common.fields[i]) ? common : { ...common, fields };
  }
  return common;
}

// A value written as a tag is a value of each union whose variant holds it, so beside values of one
// such union it is that union's: `if b then v else None`, with `v` a `Pick`, is a `Pick`. A generic
// union's parameter the held values leave open is what the written payloads make it, and the
// expression has no type when they leave it open too.
function holdingType(
  types: readonly (TypeExpr | null)[],
  sym: SymbolTable,
): TypeExpr | "open" | null {
  const held = types.find((t) => t !== null && writtenVariants(t) === undefined);
  if (held === undefined || held === null || unaliasType(held, sym)?.kind !== "TypeUnion") {
    return null;
  }
  const meets = (t: TypeExpr | null): boolean =>
    t !== null &&
    assignable(t, held, sym) &&
    (writtenVariants(t) !== undefined || assignable(held, t, sym));
  if (!types.every(meets)) return null;
  const decided = types.reduce<TypeExpr>(
    (acc, t) => (t !== null && writtenVariants(t) === undefined ? fillHoles(acc, t) : acc),
    held,
  );
  const written = types.flatMap((t) => writtenVariants(t) ?? []);
  const applied = decided.kind === "TypeApp" ? appliedTo(decided, written, sym, decided.pos) : null;
  const common = applied === null ? decided : fillHoles(decided, applied);
  return leavesOpen(common) ? "open" : common;
}

/** Whether `t` has a `?` anywhere in it. */
function leavesOpen(t: TypeExpr): boolean {
  switch (t.kind) {
    case "TypePrim":
      return false;
    case "TypeRef":
      return isUndecided(t);
    case "TypeApp":
      return t.args.some(leavesOpen);
    case "TypeRecord":
      return t.fields.some((f) => leavesOpen(f.type));
    case "TypeUnion":
      return t.variants.some((v) => v.payloads.some(leavesOpen));
    case "TypeNominal":
    case "TypeRefinement":
      return leavesOpen(t.inner);
  }
}

function sharedBase(
  types: readonly (TypeExpr | null)[],
  first: TypeExpr,
  sym: SymbolTable,
): TypeExpr | null {
  const base = unaliasType(first, sym);
  if (base === null) return null;
  const meets = (t: TypeExpr | null): boolean =>
    t !== null && assignable(t, base, sym) && assignable(base, t, sym);
  return types.every(meets) ? base : null;
}
