import type { Expr, Pos, TypeExpr } from "./ast.ts";
import { isPrimTypeName, type PrimName } from "./stdlib-types.ts";

export type BuiltinArity = { readonly min: number; readonly max: number };

const exactly = (n: number): BuiltinArity => ({ min: n, max: n });
const atLeast = (n: number): BuiltinArity => ({ min: n, max: Number.POSITIVE_INFINITY });

export const BUILTIN_CALLS: ReadonlyMap<string, BuiltinArity> = new Map([
  ["now", exactly(0)],
  ["random", exactly(0)],
  ["fmt", atLeast(1)],
  ["panic", exactly(1)],
  ["file-url", exactly(1)],
  ["prefers-dark", exactly(0)],
]);

// Kept out of BUILTIN_CALLS so the checker reports it outside a property-test invariant: its
// lowering reads `_init` and `_event`, which only a trial binds.
export const RUN_REDUCER = "run-reducer";

// Builtins a call names without a qualifier: only these can collide with a `fn` name.
export const UNQUALIFIED_BUILTIN_CALLS: ReadonlySet<string> = new Set([
  ...BUILTIN_CALLS.keys(),
  RUN_REDUCER,
]);

/** Callees codegen lowers by their full `Qualifier.member` name. */
export const QUALIFIED_BUILTIN_CALLS: ReadonlyMap<string, BuiltinArity> = new Map([
  ["EffectId.none", exactly(0)],
  ["Duration.ms", exactly(1)],
  ["Duration.s", exactly(1)],
  ["Duration.m", exactly(1)],
  ["Duration.min", exactly(1)],
  ["Duration.h", exactly(1)],
  ["Duration.d", exactly(1)],
  ["Duration.days", exactly(1)],
  ["Bytes.from-text", exactly(1)],
  ["Bytes.from-base64", exactly(1)],
  ["Bytes.from-bytes", exactly(1)],
  ["Decoder.Json", exactly(1)],
  ["Decoder.Text", exactly(0)],
  ["Decoder.Bytes", exactly(0)],
  ["Decoder.None", exactly(0)],
]);

export const QUALIFIED_CALL_NAMESPACES: ReadonlySet<string> = new Set([
  "Decoder",
  "EffectId",
  "Duration",
  "Bytes",
]);

// The parser rewrites these spellings to the builtin they name, so nothing past it sees which
// spelling was written.
export const BUILTIN_MEMBERS: ReadonlyMap<string, string> = new Map([["Time.now", "now"]]);

// Kept out of QUALIFIED_CALL_NAMESPACES: isMissingNamespaceMember would then make Time.fresh() or
// a bare Time.parse an E0116 instead of the type member's report.
const BUILTIN_MEMBER_QUALIFIERS: ReadonlySet<string> = new Set(
  [...BUILTIN_MEMBERS.keys()].map((name) => name.slice(0, name.indexOf("."))),
);

// A builtin a member names is offered under that member only: the keyword `now` takes no
// parentheses, so it never repairs a call.
const MEMBER_ONLY_BUILTINS: ReadonlySet<string> = new Set(BUILTIN_MEMBERS.values());

export function qualifiedCallee(qualifier: string, member: string): string {
  const written = `${qualifier}.${member}`;
  return BUILTIN_MEMBERS.get(written) ?? written;
}

export const TYPE_MEMBER_CALLS: ReadonlyMap<string, BuiltinArity> = new Map([
  ["fresh", exactly(0)],
  ["parse", exactly(1)],
  ["show", exactly(1)],
]);

/**
 * Whether the parser can read a bare `Q.member` as a call before `Q` is resolved: any member of a
 * call namespace or of `Time`, and `fresh` / `parse` on any name. `show` waits for the checker,
 * since `Red.show` may read a tag's.
 */
export function readsBareMemberAsCall(qualifier: string, member: string): boolean {
  return (
    QUALIFIED_CALL_NAMESPACES.has(qualifier) ||
    BUILTIN_MEMBER_QUALIFIERS.has(qualifier) ||
    (member !== "show" && TYPE_MEMBER_CALLS.has(member))
  );
}

export const UNIMPLEMENTED_CALLS: ReadonlySet<string> = new Set(["trace"]);

/**
 * The spelling builtinArity and codegen lower a qualifier under: a capitalised identifier with no
 * hyphen. The parser only checks the leading capital, so `My-Type.fresh()` still parses as a
 * qualified call.
 */
const QUALIFIER_RE = /^[A-Z][A-Za-z0-9_]*$/;

export function isQualifierName(name: string): boolean {
  return QUALIFIER_RE.test(name);
}

// Written with no argument, a member of these namespaces is exactly one of their built-in calls, so
// any other (`Duration.fresh()`, `Duration.show()`, a bare `Duration.nope`) is E0116 and names no
// type. Given its argument, `parse` / `show` is the type member.
export function isMissingNamespaceMember(callee: string, argCount: number): boolean {
  const dot = callee.indexOf(".");
  return (
    dot > 0 &&
    argCount === 0 &&
    QUALIFIED_CALL_NAMESPACES.has(callee.slice(0, dot)) &&
    !QUALIFIED_BUILTIN_CALLS.has(callee)
  );
}

// One rule for checkCallee, which resolves the name against the type table, and the reference
// walker, which reads it as an edge to that type, so refs and rename see exactly the qualifiers
// checkCallee resolves. The spelling is builtinArity's and codegen's: a looser one would make
// `My-Type.fresh()`, which nothing lowers, an undefined type instead of E0116, and a stricter one
// would let a call codegen lowers skip this check.
export function typeMemberQualifier(callee: string, argCount: number): string | undefined {
  const dot = callee.indexOf(".");
  if (dot <= 0 || !TYPE_MEMBER_CALLS.has(callee.slice(dot + 1))) return undefined;
  const qualifier = callee.slice(0, dot);
  if (!QUALIFIER_RE.test(qualifier) || isMissingNamespaceMember(callee, argCount)) {
    return undefined;
  }
  return qualifier;
}

/**
 * The type a `Decoder.Json(T)` argument spells, which parses as a value (`Map(ItemId, Item)` is a
 * `Variant`). Codegen decodes by it, and the checker and the reference walker read its names as
 * types through `visitDecodedParts`, so all three take it from here. Each node keeps its source
 * position.
 */
export function decodedType(e: Expr | undefined): TypeExpr | undefined {
  if (e?.kind === "Variant") {
    if (e.payload.length === 0) {
      return isPrimTypeName(e.name)
        ? { kind: "TypePrim", name: e.name, pos: e.pos }
        : { kind: "TypeRef", name: e.name, pos: e.pos };
    }
    const args = e.payload.map(decodedType);
    if (!args.every((a): a is TypeExpr => a !== undefined)) return undefined;
    return { kind: "TypeApp", name: e.name, args, pos: e.pos };
  }
  if (e?.kind === "RecordLit") {
    const fields = e.fields.map((f) => ({ name: f.name, type: decodedType(f.value), pos: f.pos }));
    if (!fields.every((f): f is { name: string; type: TypeExpr; pos: Pos } => !!f.type)) {
      return undefined;
    }
    return { kind: "TypeRecord", fields, pos: e.pos };
  }
  return undefined;
}

type TupleLit = Extract<Expr, { kind: "TupleLit" }>;

/**
 * The `Tuple` type a tuple stands for when it is written where that type was meant: one whose items
 * each spell a type or are such a tuple themselves. `((Note, Int), Text)` stands for
 * `Tuple(Tuple(Note, Int), Text)`; a tuple with a value among its items stands for none.
 */
export function tupleTypeOf(e: TupleLit): TypeExpr | undefined {
  const args: TypeExpr[] = [];
  for (const item of e.items) {
    const t = decodedType(item) ?? (item.kind === "TupleLit" ? tupleTypeOf(item) : undefined);
    if (!t) return undefined;
    args.push(t);
  }
  return { kind: "TypeApp", name: "Tuple", args, pos: e.pos };
}

/**
 * Walks a `Decoder.Json(T)` argument in the order it is written, handing `type` each largest part
 * that spells a type and `value` each part that spells none. An argument that spells a type
 * throughout is one such part; in `{note: Note, n: 1}`, `Note` is a type and `1` a value.
 *
 * A tuple is a value, since a tuple type is written `Tuple(A, B)`, so its items are parts. `tuple`
 * is handed each outermost tuple that stands for a type (`tupleTypeOf`), with that type, ahead of
 * its items: one written where `Tuple` was meant. The tuples inside it are part of that type, so
 * they are not handed on again.
 */
export function visitDecodedParts(
  e: Expr | undefined,
  type: (t: TypeExpr) => void,
  value: (v: Expr) => void,
  tuple?: (e: TupleLit, type: TypeExpr) => void,
): void {
  if (!e) return;
  const t = decodedType(e);
  const parts = (es: readonly Expr[], inner: typeof tuple) => {
    for (const p of es) visitDecodedParts(p, type, value, inner);
  };
  if (t) type(t);
  else if (e.kind === "Variant") parts(e.payload, tuple);
  else if (e.kind === "RecordLit")
    parts(
      e.fields.map((f) => f.value),
      tuple,
    );
  else if (e.kind === "TupleLit") {
    const meant = tuple && tupleTypeOf(e);
    if (meant) tuple(e, meant);
    parts(e.items, meant ? undefined : tuple);
  } else value(e);
}

export function builtinArity(callee: string): BuiltinArity | undefined {
  const named = BUILTIN_CALLS.get(callee) ?? QUALIFIED_BUILTIN_CALLS.get(callee);
  if (named) return named;
  const dot = callee.indexOf(".");
  if (dot <= 0 || !QUALIFIER_RE.test(callee.slice(0, dot))) return undefined;
  return TYPE_MEMBER_CALLS.get(callee.slice(dot + 1));
}

const TYPED_ARGUMENTS: ReadonlyMap<string, readonly PrimName[]> = new Map([
  ["fmt", ["Text"]],
  ["file-url", ["File"]],
]);

/**
 * The types of the leading arguments of a call that reaches the builtin `callee`, `T.parse` on any
 * qualifier included. An argument past them is not held to a type here: `fmt` renders what fills
 * its template.
 */
export function builtinArgumentTypes(callee: string): readonly PrimName[] {
  const typed = TYPED_ARGUMENTS.get(callee);
  if (typed !== undefined) return typed;
  return callee.endsWith(".parse") ? ["Text"] : [];
}

/**
 * Whether `callee` names a builtin codegen has a lowering for. A program's `fn` of the same name
 * takes its calls instead (Language §1.8.5), so this alone does not say which one a call reaches.
 */
export function isBuiltinCallee(callee: string): boolean {
  return builtinArity(callee) !== undefined;
}

// A `fn` the program declares under a builtin's name wins. Codegen and the checker both ask this,
// so they cannot read one name two ways.
export function callsBuiltin(callee: string, declaresFn: (name: string) => boolean): boolean {
  if (UNQUALIFIED_BUILTIN_CALLS.has(callee)) return !declaresFn(callee);
  return isBuiltinCallee(callee);
}

export function calleeCandidates(fnNames: Iterable<string>, missing?: string): string[] {
  const base = [
    ...[...BUILTIN_CALLS.keys()].filter((name) => !MEMBER_ONLY_BUILTINS.has(name)),
    ...QUALIFIED_BUILTIN_CALLS.keys(),
    ...BUILTIN_MEMBERS.keys(),
    ...fnNames,
  ];
  const dot = missing === undefined ? -1 : missing.indexOf(".");
  if (missing === undefined || dot <= 0 || !QUALIFIER_RE.test(missing.slice(0, dot))) return base;
  const qualifier = missing.slice(0, dot);
  return [...base, ...[...TYPE_MEMBER_CALLS.keys()].map((m) => `${qualifier}.${m}`)];
}
