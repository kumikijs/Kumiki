import {
  assignable,
  asWritten,
  isOpaque,
  recordFieldType,
  type TypeEnv,
  typeToString,
  unaliasType,
  unknownType,
  writtenVariants,
} from "../assignable.ts";
import {
  assertNever,
  type Expr,
  type FragmentShape,
  type KeyKind,
  type Pos,
  type TypeExpr,
} from "../ast.ts";
import { fragmentCall, KNOWN_METHODS } from "../codegen.ts";
import { keyRepresentation } from "../key-representation.ts";
import { didYouMean, isMeant, meantBy, respelled } from "../other-names.ts";
import {
  type FragmentArgument,
  type FragmentPositional,
  type FragmentPositionals,
  fragmentArgument,
  fragmentBinds,
  hasMember,
  isReceiver,
  isTypeArgumentParam,
  memberArity,
  type Receiver,
  receiverParams,
  receiversOf,
  TYPE_ARGUMENT_OF,
  UNIVERSAL_MEMBERS,
} from "../stdlib-members.ts";
import {
  BUILTIN_TYPE_CONSTRUCTORS,
  BUILTIN_UNION_PAYLOADS,
  STDLIB_TYPES,
  unionTagReading,
} from "../stdlib-types.ts";
import { unwrappedType } from "./against.ts";
import { bindLocal, type Ctx, innerScope, type KumikiError, type SymbolTable } from "./context.ts";
import { startsFromEmptyBraces, takesEmptyBraces } from "./fold-place.ts";
import { initAsUsed } from "./fold-use.ts";
import {
  commonType,
  container,
  inferType,
  isKnown,
  keepWritten,
  primFieldType,
  typeName,
} from "./infer.ts";
import { firstUnionHolding } from "./patterns.ts";

type MemberClass = "field" | "member" | "union-member" | "unknown" | "undecidable";

export function classifyMember(raw: TypeExpr | null, field: string, sym: SymbolTable): MemberClass {
  const t = unaliasType(raw, sym);
  if (!t) return "undecidable";

  if (t.kind === "TypeRecord") {
    if (recordFieldType(t, field) !== null) return "field";
    return UNIVERSAL_MEMBERS.has(field) ? "member" : "unknown";
  }

  if (t.kind === "TypeUnion") {
    const has = UNIVERSAL_MEMBERS.has(field) || unionMemberReceiver(t, field, sym) !== null;
    return has ? "union-member" : "unknown";
  }

  const receivers = memberReceivers(raw, t, sym);
  if (receivers === null) return "undecidable";

  if (t.kind === "TypePrim" && primFieldType(t.name, field) !== null) return "field";

  return receivers.some((r) => hasMember(r, field)) ? "member" : "unknown";
}

// The `is-` member that tests a value for each tag of `Option` and `Result`.
const TAG_TESTS: ReadonlyMap<string, { receiver: "Option" | "Result"; tag: string }> = new Map(
  [...BUILTIN_UNION_PAYLOADS].flatMap(([receiver, tags]) =>
    [...tags.keys()].map((tag) => [`is-${tag.toLowerCase()}`, { receiver, tag }] as const),
  ),
);

/**
 * The `Option` or `Result` that types `member` on a union, or null where the union has no such
 * member. The runtime reads a member off the variant object the value holds, and these members read
 * it by its tag. An `is-` member tests the tag alone, so a union that names the tag has it. Any
 * other member reads the payload once the tag is `Some` or `Ok`, and on any other variant `.get`
 * hands the variant itself back and `.filter` reads its keys as a Map's entries, so a union has it
 * only where every variant is one of those tags ({@link unionAsTagReceiver}).
 */
export function unionMemberReceiver(
  recv: TypeExpr | null,
  member: string,
  sym: SymbolTable,
): TypeExpr | null {
  const u = unaliasType(recv, sym);
  if (u?.kind !== "TypeUnion") return null;
  const test = TAG_TESTS.get(member);
  if (test !== undefined) {
    if (!u.variants.some((v) => v.name === test.tag)) return null;
    return container(test.receiver, unknownArgs(test.receiver, u.pos), u.pos);
  }
  const read = unionAsTagReceiver(u, sym);
  const has = read?.kind === "TypeApp" && isReceiver(read.name) && hasMember(read.name, member);
  return has ? read : null;
}

/**
 * A program's own union read as the `Option` or `Result` whose tags its variants are, each carrying
 * the payloads its tag does there, each type argument the payload of the variant that holds it (`?`
 * where none does). `null` for any other type, and for a union with a variant that is not such a
 * tag.
 */
export function unionAsTagReceiver(recv: TypeExpr | null, env: TypeEnv): TypeExpr | null {
  const u = unaliasType(recv, env);
  if (u?.kind !== "TypeUnion") return null;
  const read = unionTagReading(u.variants);
  if (read === null) return null;
  return container(
    read.name,
    read.args.map((arg) => arg ?? unknownType(u.pos)),
    u.pos,
  );
}

function unknownArgs(name: string, pos: Pos): TypeExpr[] {
  return Array.from({ length: BUILTIN_TYPE_CONSTRUCTORS.get(name) ?? 0 }, () => unknownType(pos));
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

/**
 * E0213 for a member of `raw` given a number of arguments its signature does not take, or null where
 * it takes them.
 */
export function memberCountError(
  raw: TypeExpr | null,
  member: string,
  given: number,
  pos: Pos,
  sym: SymbolTable,
): KumikiError | null {
  const t = unionAsTagReceiver(raw, sym) ?? unaliasType(raw, sym);
  const arity = memberArity(member, (t && memberReceivers(raw, t, sym)) ?? undefined);
  if (arity === undefined || (given >= arity.min && given <= arity.max)) return null;
  const wanted = arity.min === arity.max ? `${arity.min}` : `${arity.min} or ${arity.max}`;
  return {
    code: "E0213",
    kind: "call-arity-mismatch",
    message: `Method ".${member}" expects ${wanted} argument(s) but got ${given}`,
    pos,
  };
}

export function receiverName(raw: TypeExpr | null, t: TypeExpr, sym: SymbolTable): string {
  return isStdlibDuration(raw, sym) ? "Duration" : typeName(t, sym);
}

/**
 * E0602's message for a write through the member step `.field`, or null where `.get` is a step:
 * where it unwraps, on an `Option` or a `Result` and on a union that reads as one. A member is
 * never a step of a path but `.get` (language.md), on the left of `:=` and in a `bind=` target
 * alike, so the `:=` and `bind=` messages differ only in `verb`.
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
  if (field === "get" && unwrappedType(base, sym) !== null) return null;
  if (member === "member") {
    return `${through}: it is a member of "${receiverName(raw, base, sym)}", not a field`;
  }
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

function noMemberMessage(
  raw: TypeExpr | null,
  t: TypeExpr,
  field: string,
  sym: SymbolTable,
): string {
  if (t.kind === "TypeRecord") return `Record type has no field or method ".${field}"`;
  if (t.kind === "TypeUnion") {
    return `Type "${typeToString(raw ?? t)}" has no member ".${field}" — a union has no fields; read a variant's payload with a match`;
  }
  const none = `Type "${receiverName(raw, t, sym)}" has no member ".${field}"`;
  return t.kind === "TypeApp" && t.name === "Tuple"
    ? `${none} — a Tuple has no fields; read its items with a match`
    : none;
}

/** Where a member is written, and with how many arguments it is called, when it is. */
export type WrittenMember = { readonly pos?: Pos | undefined; readonly given?: number };

/**
 * What `name`, which no value of `raw` has, was likely meant as: the end of a message that says so,
 * and the names `kumiki fix` can write in its place, which take the arguments it is given. A type
 * that is not decided may have any member.
 */
export function meantMember(
  raw: TypeExpr | null,
  name: string,
  { pos, given }: WrittenMember,
  sym: SymbolTable,
  join?: string,
): { hint: string } & Pick<KumikiError, "didYouMean" | "namePos"> {
  const t = unaliasType(raw, sym);
  const fields = given === undefined && t?.kind === "TypeRecord" ? t.fields.map((f) => f.name) : [];
  const members = [...KNOWN_METHODS].filter((m) => {
    const of = classifyMember(raw, m, sym);
    return of === "undecidable" || of === "member" || of === "union-member";
  });
  const receivers = (t && memberReceivers(raw, t, sym)) ?? undefined;
  const takesGiven = (m: string): boolean => {
    if (fields.includes(m)) return true;
    const arity = memberArity(m, receivers);
    return arity !== undefined && arity.min <= (given ?? 0) && (given ?? 0) <= arity.max;
  };
  // A member of another receiver is spelled as it is meant, so a near name is no other spelling.
  const near = receiversOf(name).length > 0 ? [] : [...fields, ...members].filter(takesGiven);
  const same = respelled(name, "member", [...fields, ...members]);
  const meant = isMeant(same) ? same : meantBy(name, "member", near, fields);
  const fitting = meant.names.filter(takesGiven);
  const hint = didYouMean(meant, (m) => `.${m}${takesGiven(m) ? "" : "(…)"}`, join);
  if (fitting.length === 0 || fitting.length < meant.names.length) return { hint };
  return { hint, didYouMean: fitting, ...(pos === undefined ? {} : { namePos: pos }) };
}

export function undefMemberError(
  raw: TypeExpr | null,
  t: TypeExpr,
  field: string,
  pos: Pos,
  sym: SymbolTable,
  written: WrittenMember,
): KumikiError {
  const owners = receiversOf(field);
  const none = noMemberMessage(raw, t, field, sym);
  const head = owners.length > 0 ? `${none} — it is a member of ${owners.join(" / ")}` : none;
  const join = head.includes(" — ") ? "; " : " — ";
  const { hint, ...repair } = meantMember(raw, field, written, sym, join);
  return { code: "E0108", kind: "undef-member", message: head + hint, pos, ...repair };
}

/** E0108 for `recv.field(…)`, a call of a field: a field is read, and holds nothing to call. */
export function fieldCallError(
  raw: TypeExpr | null,
  t: TypeExpr,
  field: string,
  pos: Pos,
): KumikiError {
  return {
    code: "E0108",
    kind: "undef-member",
    message: `".${field}" is a field of "${typeToString(raw ?? t)}", not a method — read it without parentheses`,
    pos,
  };
}

/** Where the text of the string literal at `pos` starts. */
export const insideQuotes = (pos: Pos): Pos => ({ ...pos, col: pos.col + 1 });

/**
 * E0108 for a key that names no field of a record or a `File`. A key naming a member every value has
 * gets its own message, since a key reads fields only.
 */
export function undefFieldError(
  raw: TypeExpr | null,
  t: TypeExpr,
  field: string,
  pos: Pos,
  sym: SymbolTable,
): KumikiError {
  if (!UNIVERSAL_MEMBERS.has(field)) {
    return undefMemberError(raw, t, field, pos, sym, { pos: insideQuotes(pos) });
  }
  const head = t.kind === "TypeRecord" ? "Record type" : `Type "${receiverName(raw, t, sym)}"`;
  return {
    code: "E0108",
    kind: "undef-member",
    pos,
    message: `${head} has no field "${field}" — it is a member, written ".${field}", and a key reads a field`,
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

/**
 * `recv` with each type argument that is a value of the union of one variant read beside the
 * values `call`'s arguments place there, as the first union that declares their tags too and holds
 * it, or as undecided where no union does (language.md, Syntax). The argument is then checked
 * against that union, and the result is typed by it.
 */
export function receiverBeside(
  recv: TypeExpr | null,
  call: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  const t = unaliasType(recv, sym);
  if (t?.kind !== "TypeApp" || !t.args.some(isWrittenUnion)) return recv;
  const args = [...t.args];
  for (const [at, tags] of placedTags(placements(t, call, sym, ctx), sym)) {
    const placed = t.args[at] ?? null;
    if (placed?.kind !== "TypeUnion") continue;
    const written = writtenVariants(placed)?.[0];
    if (written === undefined || tags.every((tag) => placed.variants.some((v) => v.name === tag))) {
      continue;
    }
    args[at] = firstUnionHolding(placed, written.tag, tags, sym) ?? unknownType(placed.pos);
  }
  return args.every((a, i) => a === t.args[i]) ? recv : container(t.name, args, t.pos);
}

/**
 * `recv` as `call`'s result holds it once the values its arguments place there are in it. A type
 * argument `recv` leaves open is what those values make it: `[].push("a")` is a `List(Text)`, and
 * `Err("x").or(Ok(1))` a `Result(Int, Text)`. `beside` is `recv` as `receiverBeside` reads it, which
 * decides an argument that is the union of one variant.
 */
export function receiverHolding(
  recv: TypeExpr | null,
  beside: TypeExpr | null,
  call: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  const t = unaliasType(recv, sym);
  const read = unaliasType(beside, sym);
  if (t?.kind !== "TypeApp" || read?.kind !== "TypeApp" || !t.args.some(isOpen)) return beside;
  const args = [...read.args];
  const written = [writtenVariants(t)];
  const joined = [...t.args];
  for (const { at, type, of } of placements(t, call, sym, ctx)) {
    if (of !== undefined) written.push(writtenVariants(of));
    const a = t.args[at];
    if (a === undefined || type === null || isWrittenUnion(a) || !assignable(type, a, sym))
      continue;
    const held = joined[at] ?? a;
    args[at] = joined[at] = commonType([held, type], sym) ?? held;
  }
  const held = container(t.name, args, t.pos);
  return written.every((w) => w !== undefined)
    ? asWritten(held, [...new Set(written.flat())])
    : held;
}

const isWrittenUnion = (t: TypeExpr): boolean =>
  t.kind === "TypeUnion" && writtenVariants(t) !== undefined;

/** Whether `t` has a place a further value may widen: a `?`, or one read as the tags written there. */
function isOpen(t: TypeExpr): boolean {
  if (writtenVariants(t) !== undefined) return true;
  if (t.kind === "TypeApp") return t.args.some(isOpen);
  if (t.kind === "TypeRecord") return t.fields.some((f) => isOpen(f.type));
  return holes(t) > 0;
}

// A `get-or`'s default is the argument at the index of the place it goes in: a Map's value, or an
// `Option`'s or a `Result`'s payload.
const DEFAULT_PLACE: ReadonlyMap<string, number> = new Map([
  ["Map", 1],
  ["Option", 0],
  ["Result", 0],
]);

/**
 * A value a call's argument places in the type argument at `at`: the argument itself, or one that
 * `of`, another container of the receiver's type, holds.
 */
type Placement = { at: number; type: TypeExpr | null; arg?: Expr; of?: TypeExpr };

/** The values `call`'s arguments place in the type arguments of `t`. */
function placements(
  t: TypeExpr & { kind: "TypeApp" },
  call: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  ctx: Ctx,
): Placement[] {
  const placed: Placement[] = [];
  const place = (at: number, arg: Expr): void => {
    placed.push({ at, type: inferType(arg, sym, ctx), arg });
  };
  const params = receiverParams(t.name, call.method) ?? [];
  const fragment = fragmentArgument(call.method);
  for (const [i, arg] of call.args.entries()) {
    if (fragment?.index === i) continue;
    if (call.method === "get-or" && DEFAULT_PLACE.get(t.name) === i) {
      place(i, arg);
      continue;
    }
    const param = params[i];
    // A list literal where a Set is declared is the Set of its items.
    if (param === "self" && t.name === "Set" && arg.kind === "ListLit") {
      for (const item of arg.items) place(TYPE_ARGUMENT_OF.T, item);
    } else if (param === "self") {
      const other = unaliasType(inferType(arg, sym, ctx), sym);
      if (other?.kind !== "TypeApp") continue;
      if (t.name === "Set" && other.name === "List") {
        placed.push({ at: TYPE_ARGUMENT_OF.T, type: other.args[0] ?? null });
      }
      if (other.name !== t.name) continue;
      for (const [at, type] of other.args.entries()) placed.push({ at, type, of: other });
    } else if (param !== undefined && isTypeArgumentParam(param)) {
      place(TYPE_ARGUMENT_OF[param], arg);
    }
  }
  return placed;
}

/** The tags of the values placed in each type argument, by its index. */
function placedTags(placed: readonly Placement[], sym: SymbolTable): Map<number, string[]> {
  const tags = new Map<number, string[]>();
  for (const { at, type, arg } of placed) {
    // A variant is its own tag, whatever payloads it is written with.
    const own = arg?.kind === "Variant" ? [arg.name] : tagsOfType(type, sym);
    tags.set(at, [...(tags.get(at) ?? []), ...own]);
  }
  return tags;
}

function tagsOfType(t: TypeExpr | null, sym: SymbolTable): string[] {
  const u = unaliasType(t, sym);
  return u?.kind === "TypeUnion" ? u.variants.map((v) => v.name) : [];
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
  const found = bindingRow(recv, call.method, sym);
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

/** Whether `a`, a fragment argument, names a `fn` bare, which stands for a call the method makes. */
export function isFragmentFnName(a: Expr, sym: SymbolTable, ctx: Ctx): a is Expr & { kind: "Ref" } {
  return (
    a.kind === "Ref" && !ctx.localBinds.has(a.name) && !sym.slots.has(a.name) && sym.fns.has(a.name)
  );
}

/**
 * The expression a fragment argument stands for: itself, or, for a bare `fn` name, the call the
 * lowering makes of it.
 */
export function fragmentBody(a: Expr, sym: SymbolTable, ctx: Ctx): Expr {
  if (!isFragmentFnName(a, sym, ctx)) return a;
  return fragmentCall(a.name, sym.fns.get(a.name)?.params.length ?? 0, a.pos);
}

/**
 * The scope `body`, `call`'s fragment over `recv`, is read in, with its positionals bound, and the
 * accumulator where the method is a `fold`, whose type `$1` has there. Every reading of a fragment
 * takes its scope from here, so its check and the type of its call cannot bind a positional two ways.
 */
export function bindFragment(
  recv: TypeExpr | null,
  call: Expr & { kind: "MethodCall" },
  body: Expr,
  sym: SymbolTable,
  ctx: Ctx,
): { scope: Ctx; acc: Accumulator | null } {
  const fragment = fragmentArgument(call.method);
  const [first, second] = fragmentBindings(recv, call, sym, ctx);
  // `fold`'s fragment answers the next `$1`, so `$1` and its result share the accumulator's type.
  const init = call.args[0];
  const acc =
    fragment?.second === "element" && init !== undefined
      ? foldAccumulator(call, init, { written: first, elem: second, body }, sym, ctx)
      : null;
  const scope = innerScope(ctx);
  bindLocal(scope, "$1", acc?.type ?? first);
  const shape = fragment?.second === "pair-value" ? fragmentShape(recv, call, sym, ctx) : undefined;
  if (shape === "value" || shape === "key") {
    scope.localBinds.delete("$2");
    scope.localTypes.delete("$2");
    scope.oneValueFragment = { method: call.method, hides: ctx.localBinds.has("$2"), shape };
  } else if (fragment !== undefined && fragmentBinds(fragment) === 2) {
    bindLocal(scope, "$2", second);
  }
  return { scope, acc };
}

/**
 * The accumulator of `fold`, the call `call`. One that starts from a `{}`, which is no more a Map
 * than a Set or a record, has the type of the place the `fold` lands in, or is what the fragment
 * uses `$1` as, or what it answers; `null` where none of them says.
 */
function foldAccumulator(
  call: Expr & { kind: "MethodCall" },
  init: Expr,
  { written, elem, body }: { written: TypeExpr | null; elem: TypeExpr | null; body: Expr },
  sym: SymbolTable,
  ctx: Ctx,
): Accumulator | null {
  if (!startsFromEmptyBraces(init)) return accumulatorType(written, elem, body, sym, ctx);
  const landing = (type: TypeExpr): Accumulator => {
    const scope = innerScope(ctx);
    bindLocal(scope, "$1", type);
    bindLocal(scope, "$2", elem);
    return { type, result: inferType(body, sym, scope) };
  };
  const declared = sym.declaredFolds.get(call);
  if (declared !== undefined && takesEmptyBraces(declared, init, sym)) return landing(declared);
  const used = initAsUsed(init, written, { elem, fragment: body }, sym, ctx);
  const acc = accumulatorType(used, elem, body, sym, ctx);
  return acc ?? (declared === undefined ? null : { type: declared, result: null });
}

/** How many times `accumulatorType` reads the fragment, each time with the type it widened to. */
const ACCUMULATOR_READINGS = 4;

/** `fold`'s accumulator, and the fragment's result as it was last read, `null` where undecided. */
type Accumulator = { type: TypeExpr; result: TypeExpr | null };

/**
 * `fold`'s accumulator: the fragment's result type where only the init's type fits it (an `Int`
 * init answered a `Float`) or where it fills a hole the init's type leaves (`[]` answered a
 * `List(Int)`), otherwise the init's type, so a tie or a mismatch keeps what the init gives. The
 * value is the init's or an answer's, so it was written as any tag either was. A type that changes
 * is the next `$1`, so the fragment is read again with it until it answers nothing new, at most
 * `ACCUMULATOR_READINGS` times. `null` when the init has no type.
 */
function accumulatorType(
  init: TypeExpr | null,
  elem: TypeExpr | null,
  body: Expr,
  sym: SymbolTable,
  ctx: Ctx,
): Accumulator | null {
  if (init === null || !isKnown(init, sym)) return null;
  let acc = init;
  let result: TypeExpr | null = null;
  for (let reading = 0; reading < ACCUMULATOR_READINGS; reading++) {
    const scope = innerScope(ctx);
    bindLocal(scope, "$1", acc);
    bindLocal(scope, "$2", elem);
    result = inferType(body, sym, scope);
    if (result === null) return { type: acc, result };
    const fits = assignable(result, acc, sym);
    const holds = assignable(acc, result, sym);
    if (!fits && !holds) return { type: acc, result };
    const widens = holds && (!fits || holes(result) < holes(acc));
    const next = keepWritten(widens ? result : acc, [acc, result]);
    if (!widens && writtenTags(next) === writtenTags(acc)) return { type: next, result };
    acc = next;
  }
  // The tags of a further answer are not known, so the value is claimed to be written as none.
  return { type: keepWritten(acc, [null]), result };
}

/** The tags written at each place of `t`, as one text. */
function writtenTags(t: TypeExpr): string {
  const here = new Set(writtenVariants(t)?.map((v) => v.tag));
  const within =
    t.kind === "TypeApp" ? t.args : t.kind === "TypeRecord" ? t.fields.map((f) => f.type) : [];
  return `${[...here].sort().join("|")}(${within.map(writtenTags).join(",")})`;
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

/** As {@link fragmentRow}, reading a program's own union as {@link unionAsTagReceiver} does. */
function bindingRow(recv: TypeExpr | null, method: string, sym: SymbolTable) {
  return fragmentRow(recv, method, sym) ?? fragmentRow(unionAsTagReceiver(recv, sym), method, sym);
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
  const found = bindingRow(recv, call.method, sym);
  if (found === null || found.fragment.second !== "pair-value") return null;
  const { row } = found;
  if (row.length === 2) return "key-value";
  if (KEYED.has(found.app.name)) return "key";
  return elementShape(positionalType(row[0], found.app, call, sym, ctx), sym).shape;
}

export function elementShape(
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

    case "member":
    case "union-member": {
      // A bare `.get` is held to its receiver's count by `checkBareGetArity`.
      const miscounted = e.field === "get" ? null : memberCountError(raw, e.field, 0, e.pos, sym);
      if (miscounted !== null) {
        errors.push(miscounted);
        return;
      }
      e.accessKind = "shortcut";
      const kind = keyKindOfReader(t, e.field, sym);
      if (kind) e.keyKind = kind;
      return;
    }

    case "unknown":
      errors.push(undefMemberError(raw, t, e.field, e.pos, sym, { pos: e.namePos }));
      return;

    case "undecidable":
      // A receiver whose type is not known: the name-based shortcut stays, with no diagnostic.
      return;

    default:
      assertNever(member);
  }
}
