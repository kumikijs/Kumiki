import type { Expr, Pos, TypeExpr } from "./ast.ts";
import { isPrimTypeName, type PrimName } from "./stdlib-types.ts";

export type BuiltinArity = { readonly min: number; readonly max: number };

/** `any` is a value of any type, and `decoded type` the type a decoder reads, which is no value. */
export type BuiltinParam = PrimName | "List(Int)" | "any" | "decoded type";

/** A builtin's parameters, and what each argument past them is where it takes any number more. */
export type BuiltinCall = BuiltinArity & {
  readonly params: readonly BuiltinParam[];
  readonly rest?: BuiltinParam;
};

const takes = (...params: BuiltinParam[]): BuiltinCall => ({
  min: params.length,
  max: params.length,
  params,
});
const takesMore = (params: BuiltinParam[], rest: BuiltinParam): BuiltinCall => ({
  min: params.length,
  max: Number.POSITIVE_INFINITY,
  params,
  rest,
});

export const BUILTIN_CALLS: ReadonlyMap<string, BuiltinCall> = new Map([
  ["now", takes()],
  ["random", takes()],
  ["fmt", takesMore(["Text"], "any")],
  ["panic", takes("Text")],
  ["file-url", takes("File")],
  ["prefers-dark", takes()],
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
export const QUALIFIED_BUILTIN_CALLS: ReadonlyMap<string, BuiltinCall> = new Map([
  ["EffectId.none", takes()],
  ["Duration.ms", takes("Float")],
  ["Duration.s", takes("Float")],
  ["Duration.m", takes("Float")],
  ["Duration.min", takes("Float")],
  ["Duration.h", takes("Float")],
  ["Duration.d", takes("Float")],
  ["Duration.days", takes("Float")],
  ["Bytes.from-text", takes("Text")],
  ["Bytes.from-base64", takes("Text")],
  ["Bytes.from-bytes", takes("List(Int)")],
  ["Decoder.Json", takes("decoded type")],
  ["Decoder.Text", takes()],
  ["Decoder.Bytes", takes()],
  ["Decoder.None", takes()],
  ["Decoder.Response", takes("Decoder")],
  ["Decoder.Event", takes("Decoder")],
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

export const TYPE_MEMBER_CALLS: ReadonlyMap<string, BuiltinCall> = new Map([
  ["fresh", takes()],
  ["parse", takes("Text")],
  ["from-json", takes("Text")],
  ["show", takes("any")],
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
 * The spelling of a qualifier: a capitalised identifier, which is what the parser reads
 * `My-Type.fresh()` as a qualified call by.
 */
const QUALIFIER_RE = /^[A-Z][A-Za-z0-9_-]*$/;

function isQualifierName(name: string): boolean {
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

/** The member a qualified call names (`show` in `Int.show(v)`), or `null` for any other callee. */
export function qualifiedMember(callee: string): string | null {
  const dot = callee.indexOf(".");
  return dot > 0 && isQualifierName(callee.slice(0, dot)) ? callee.slice(dot + 1) : null;
}

// One rule for checkCallee, which resolves the name against the type table, and the reference
// walker, which reads it as an edge to that type, so refs and rename see exactly the qualifiers
// checkCallee resolves.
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

/** What the builtin `callee` takes, `T.parse` on any qualifier included. */
export function builtinCall(callee: string): BuiltinCall | undefined {
  const named = BUILTIN_CALLS.get(callee) ?? QUALIFIED_BUILTIN_CALLS.get(callee);
  if (named) return named;
  const dot = callee.indexOf(".");
  if (dot <= 0 || !QUALIFIER_RE.test(callee.slice(0, dot))) return undefined;
  return TYPE_MEMBER_CALLS.get(callee.slice(dot + 1));
}

/** What the argument at `index` of a call to `builtin` is. */
export function builtinParam(builtin: BuiltinCall, index: number): BuiltinParam {
  return builtin.params[index] ?? builtin.rest ?? "any";
}

/**
 * Whether `callee` names a builtin codegen has a lowering for. A program's `fn` of the same name
 * takes its calls instead, so this alone does not say which one a call reaches.
 */
export function isBuiltinCallee(callee: string): boolean {
  return builtinCall(callee) !== undefined;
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
