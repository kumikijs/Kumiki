import { assignable, isOpaque, recordFieldType, typeToString, unaliasType } from "../assignable.ts";
import {
  assertNever,
  type Expr,
  type FragmentShape,
  type KeyKind,
  type Pos,
  type TypeExpr,
} from "../ast.ts";
import { FIELD_ACCESS_SHORTCUTS, METHOD_MIN_ARGS } from "../codegen.ts";
import { keyRepresentation } from "../key-representation.ts";
import {
  type FragmentArgument,
  type FragmentPositional,
  type FragmentPositionals,
  fragmentArgument,
  hasMember,
  isReceiver,
  type Receiver,
  receiversOf,
  TYPE_ARGUMENT_OF,
  UNIVERSAL_MEMBERS,
} from "../stdlib-members.ts";
import { STDLIB_TYPES } from "../stdlib-types.ts";
import { unwrappedType } from "./against.ts";
import { bindLocal, type Ctx, innerScope, type KumikiError, type SymbolTable } from "./context.ts";
import { inferType, primFieldType, typeName } from "./infer.ts";

type MemberClass = "field" | "member" | "union-member" | "unknown" | "undecidable";

export function classifyMember(raw: TypeExpr | null, field: string, sym: SymbolTable): MemberClass {
  const t = unaliasType(raw, sym);
  if (!t) return "undecidable";

  if (t.kind === "TypeRecord") {
    if (recordFieldType(t, field) !== null) return "field";
    return UNIVERSAL_MEMBERS.has(field) ? "member" : "unknown";
  }

  if (t.kind === "TypeUnion") return unionMember(t, field);

  const receivers = memberReceivers(raw, t, sym);
  if (receivers === null) return "undecidable";

  if (t.kind === "TypePrim" && primFieldType(t.name, field) !== null) return "field";

  return receivers.some((r) => hasMember(r, field)) ? "member" : "unknown";
}

// The variants each receiver's members read by their tags. A program's own union that names one of
// them has that receiver's members too.
const TAG_READERS: readonly (readonly [Receiver, readonly string[]])[] = [
  ["Option", ["Some", "None"]],
  ["Result", ["Ok", "Err"]],
];

/**
 * A union has no fields, and the runtime reads a member off the variant object the value holds. So
 * a union's members are `show`, which reads any value, and the members of each receiver in
 * `TAG_READERS` whose variant it names: `.is-ok` on `Ok | Down` reads `Ok` by its tag. They are
 * their own class: the read is left to the runtime, and a write through one has no place to land
 * but `.get`. Any other name is unknown, a field step or another receiver's member alike: a field
 * step reads the variant object, never a payload, and `.filter` on `A(Int) | B` would read the
 * variant object's keys as a Map's entries.
 */
function unionMember(t: TypeExpr & { kind: "TypeUnion" }, field: string): MemberClass {
  if (UNIVERSAL_MEMBERS.has(field)) return "union-member";
  const tags = new Set(t.variants.map((v) => v.name));
  const answered = TAG_READERS.some(
    ([receiver, read]) => hasMember(receiver, field) && read.some((tag) => tags.has(tag)),
  );
  return answered ? "union-member" : "unknown";
}

export function memberReceivers(
  raw: TypeExpr | null,
  t: TypeExpr,
  sym: SymbolTable,
): Receiver[] | null {
  const name = t.kind === "TypePrim" || t.kind === "TypeApp" ? t.name : null;
  if (name === null || !isReceiver(name)) return null;
  return isStdlibDuration(raw, sym) ? [name, "Duration"] : [name];
}

export function receiverName(raw: TypeExpr | null, t: TypeExpr, sym: SymbolTable): string {
  return isStdlibDuration(raw, sym) ? "Duration" : typeName(t, sym);
}

/**
 * E0602's message for a write through the member step `.field`, or null where `.get` is a step:
 * where it unwraps, and on any union. A member is never a step of a path but `.get` (language.md),
 * on the left of `:=` and in a `bind=` target alike, so the `:=` and `bind=` messages differ only in
 * `verb`.
 */
export function unplacedMemberMessage(
  member: "member" | "union-member",
  raw: TypeExpr | null,
  base: TypeExpr,
  field: string,
  verb: "assign" | "bind",
  sym: SymbolTable,
): string | null {
  const through = `Cannot ${verb} through ".${field}"`;
  if (member === "member") {
    if (field === "get" && unwrappedType(base) !== null) return null;
    return `${through}: it is a member of "${receiverName(raw, base, sym)}", not a field`;
  }
  if (field === "get") return null;
  return `${through}: "${typeToString(raw ?? base)}" is a union, and a union has no fields — write it whole, as the variant it now holds`;
}

const STDLIB_DURATION = STDLIB_TYPES.find((d) => d.name === "Duration");

function isStdlibDuration(t: TypeExpr | null, sym: SymbolTable): boolean {
  const seen = new Set<string>();
  let cur = t;
  while (cur !== null) {
    if (cur.kind === "TypeRefinement" || cur.kind === "TypeNominal") {
      cur = cur.inner;
      continue;
    }
    if (cur.kind !== "TypeRef" || seen.has(cur.name)) return false;
    const def = sym.types.get(cur.name);
    if (def === undefined) return false;
    if (def === STDLIB_DURATION) return true;
    seen.add(cur.name);
    cur = def.body;
  }
  return false;
}

export function undefMemberError(
  raw: TypeExpr | null,
  t: TypeExpr,
  field: string,
  pos: Pos,
  sym: SymbolTable,
): KumikiError {
  const head =
    t.kind === "TypeRecord"
      ? `Record type has no field or method ".${field}"`
      : t.kind === "TypeUnion"
        ? `Type "${typeToString(raw ?? t)}" has no member ".${field}" — a union has no fields; read a variant's payload with a match`
        : `Type "${receiverName(raw, t, sym)}" has no member ".${field}"`;
  const owners = receiversOf(field);
  return {
    code: "E0108",
    kind: "undef-member",
    message: owners.length > 0 ? `${head} — it is a member of ${owners.join(" / ")}` : head,
    pos,
  };
}

const KEY_READERS: Readonly<Record<string, ReadonlySet<string>>> = {
  Set: new Set(["to-list", "filter"]),
  Map: new Set(["keys", "entries", "filter", "map"]),
};

export const KEY_READER_NAMES: ReadonlySet<string> = new Set(
  Object.values(KEY_READERS).flatMap((names) => [...names]),
);

export function keyKindOfReader(
  recv: TypeExpr | null,
  member: string,
  sym: SymbolTable,
): KeyKind | undefined {
  const t = unaliasType(recv, sym);
  if (t?.kind !== "TypeApp" || !KEY_READERS[t.name]?.has(member)) return undefined;
  // A key type keyRepresentation cannot place (Bytes, a missing argument) reads back as the
  // string it is stored under, as a Text key does.
  return keyRepresentation(t.args[0] ?? null, sym) ?? "text";
}

// The type parameter each receiver stores as object keys, which a Map's `filter` / `map` and a
// Set's `filter` hand the fragment as an entry's key: a Map's key, and a Set's member, whose
// entry's value is `true`.
const KEYED: ReadonlyMap<string, FragmentPositional> = new Map([
  ["Map", "K"],
  ["Set", "T"],
]);

export function fragmentBindings(
  recv: TypeExpr | null,
  call: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  ctx: Ctx,
): [TypeExpr | null, TypeExpr | null] {
  const found = fragmentRow(recv, call.method, sym);
  if (found === null) return [null, null];
  const { row, app } = found;
  if (row.length === 2) {
    return [
      positionalType(row[0], app, call, sym, ctx),
      positionalType(row[1], app, call, sym, ctx),
    ];
  }
  const only = positionalType(row[0], app, call, sym, ctx);
  return found.fragment.second === "pair-value" && !KEYED.has(app.name)
    ? pairOrElement(only, sym)
    : [only, null];
}

/** How many times `accumulatorType` reads the fragment, each time with the type it widened to. */
const ACCUMULATOR_READINGS = 4;

/**
 * `fold`'s accumulator: the fragment's result type where only the init's type fits it (an `Int`
 * init answered a `Float`) or where it fills a hole the init's type leaves (`[]` answered a
 * `List(Int)`), otherwise the init's type, so a tie or a mismatch keeps what the init gives. A
 * widened type is the next `$1`, so the fragment is read again with it until it answers no wider
 * one, at most `ACCUMULATOR_READINGS` times. `null` when the init has no type.
 */
export function accumulatorType(
  init: TypeExpr | null,
  elem: TypeExpr | null,
  body: Expr,
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  if (init === null) return null;
  let acc = init;
  for (let reading = 0; reading < ACCUMULATOR_READINGS; reading++) {
    const scope = innerScope(ctx);
    bindLocal(scope, "$1", acc);
    bindLocal(scope, "$2", elem);
    const result = inferType(body, sym, scope);
    if (result === null || !assignable(acc, result, sym)) return acc;
    const widens = !assignable(result, acc, sym) || holes(result) < holes(acc);
    if (!widens) return acc;
    acc = result;
  }
  return acc;
}

/** How many `?` a type leaves undecided. */
function holes(t: TypeExpr): number {
  const sum = (ts: readonly TypeExpr[]) => ts.reduce((n, inner) => n + holes(inner), 0);
  switch (t.kind) {
    case "TypePrim":
      return 0;
    case "TypeRef":
      return t.name === "?" ? 1 : 0;
    case "TypeApp":
      return sum(t.args);
    case "TypeRecord":
      return sum(t.fields.map((f) => f.type));
    case "TypeUnion":
      return sum(t.variants.flatMap((v) => v.payloads));
    case "TypeNominal":
    case "TypeRefinement":
      return holes(t.inner);
  }
}

/** `method`'s fragment argument and its row for `recv`, or `null` when `recv` has no such row. */
export function fragmentRow(
  recv: TypeExpr | null,
  method: string,
  sym: SymbolTable,
): {
  fragment: FragmentArgument;
  app: TypeExpr & { kind: "TypeApp" };
  row: FragmentPositionals;
} | null {
  const fragment = fragmentArgument(method);
  const app = unaliasType(recv, sym);
  if (fragment === undefined || app?.kind !== "TypeApp") return null;
  const rows: Readonly<Record<string, FragmentPositionals | undefined>> = fragment.on;
  const row = Object.hasOwn(rows, app.name) ? rows[app.name] : undefined;
  return row === undefined ? null : { fragment, app, row };
}

/**
 * A Map's key or a Set's member is typed only when it reads back as a value of its type: a type
 * parameter or a `Bytes` one is handed over as the string it is stored under. `{}` as a fold's
 * init infers to nothing, being the empty Map and the empty Set alike.
 */
function positionalType(
  p: FragmentPositional,
  app: TypeExpr & { kind: "TypeApp" },
  call: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  if (p === "Acc") {
    const init = call.args[0];
    return init === undefined ? null : inferType(init, sym, ctx);
  }
  const arg = app.args[TYPE_ARGUMENT_OF[p]] ?? null;
  return KEYED.get(app.name) === p && keyRepresentation(arg, sym) === null ? null : arg;
}

export function fragmentShape(
  recv: TypeExpr | null,
  call: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  ctx: Ctx,
): FragmentShape | null {
  if (isOpaque(recv, sym)) return "undecided";
  const found = fragmentRow(recv, call.method, sym);
  if (found === null || found.fragment.second !== "pair-value") return null;
  const { row } = found;
  if (row.length === 2) return "key-value";
  if (KEYED.has(found.app.name)) return "key";
  return elementShape(positionalType(row[0], found.app, call, sym, ctx), sym).shape;
}

function elementShape(
  elem: TypeExpr | null,
  sym: SymbolTable,
):
  | { shape: "pair"; halves: [TypeExpr | null, TypeExpr | null] }
  | { shape: "value" | "undecided" } {
  const u = unaliasType(elem, sym);
  if (u === null || u.kind === "TypeRef") return { shape: "undecided" };
  if (u.kind === "TypeApp" && u.name === "Tuple" && u.args.length === 2) {
    return { shape: "pair", halves: [u.args[0] ?? null, u.args[1] ?? null] };
  }
  return { shape: "value" };
}

/** `$1` / `$2` for a fragment handed `elem`, typed the way {@link elementShape} binds them. */
function pairOrElement(
  elem: TypeExpr | null,
  sym: SymbolTable,
): [TypeExpr | null, TypeExpr | null] {
  const el = elementShape(elem, sym);
  if (el.shape === "pair") return el.halves;
  return el.shape === "value" ? [elem, null] : [null, null];
}

export function classifyFieldAccess(
  e: Expr & { kind: "FieldAccess" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const raw = inferType(e.base, sym, ctx);
  const t = unaliasType(raw, sym);
  if (!t) return; // dynamic — keep name-based shortcut dispatch, no diagnostic

  const member = classifyMember(raw, e.field, sym);
  switch (member) {
    case "field":
      e.accessKind = "field";
      return;

    case "member": {
      const min = METHOD_MIN_ARGS.get(e.field);
      if (min !== undefined && !FIELD_ACCESS_SHORTCUTS.has(e.field)) {
        errors.push({
          code: "E0213",
          kind: "call-arity-mismatch",
          message: `Method ".${e.field}" expects ${min} argument(s) but got 0`,
          pos: e.pos,
        });
        return;
      }
      e.accessKind = "shortcut";
      const kind = keyKindOfReader(t, e.field, sym);
      if (kind) e.keyKind = kind;
      return;
    }

    case "unknown":
      errors.push(undefMemberError(raw, t, e.field, e.pos, sym));
      return;

    case "union-member":
    case "undecidable":
      // The read of a runtime member on a union, or a receiver whose type is not known: the
      // name-based shortcut stays, with no diagnostic.
      return;

    default:
      assertNever(member);
  }
}
