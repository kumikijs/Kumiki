import {
  assignable,
  carriesNominal,
  heldBeside,
  isKnownTypeName,
  recordFieldType,
  typeToString,
  unaliasType,
  unknownType,
} from "../assignable.ts";
import type { Emitted, Expr, Lvalue, NumberLiteral, Pos, TypeExpr } from "../ast.ts";
import { numberLiteral } from "../ast.ts";
import { BUILTIN_EFFECTS, declaresNoInput, REDUCER_REF } from "../capabilities.ts";
import { meantBy } from "../other-names.ts";
import { fieldLeftOut, isPrimTypeName, STDLIB_TYPES } from "../stdlib-types.ts";
import { checkEmittedDecodes } from "./answer-type.ts";
import { readsCapitalisedName } from "./capitalised-names.ts";
import { type Ctx, hasError, type KumikiError, type SymbolTable } from "./context.ts";
import { fits, letInScope, type MismatchCode, pushMismatch } from "./expr.ts";
import { declareFolds, EMPTY_BRACES, refusesEmptyBraces } from "./fold-place.ts";
import { containerRead, openResult } from "./fragment-result.ts";
import {
  container,
  hasFields,
  inferType,
  isKnown,
  isPrimNamed,
  prim,
  primFieldType,
} from "./infer.ts";
import { intLiteralPrecision } from "./int-literal.ts";
import {
  bindFragment,
  fragmentBody,
  receiverBeside,
  undefFieldError,
  unionAsTagReceiver,
} from "./members.ts";
import { parseSkipsRefinement } from "./parse-refinement.ts";
import { armScope, matchedType } from "./patterns.ts";
import { checkEmittedRequest } from "./request-fields.ts";
import { noteTypedRead } from "./unhandled-read.ts";

/** What a site adds to reading a value against its declared type. */
type AgainstOptions = {
  /** The code of a mismatch, `E0201` by default. */
  readonly code?: MismatchCode;
  /** The fields of the declared record a value may leave out. */
  readonly omittable?: Omittable | undefined;
  readonly domain?: LiteralDomain;
};

export function checkAgainst(
  e: Expr,
  declared: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  options: AgainstOptions = {},
): void {
  const { code = "E0201", omittable, domain } = options;
  if (declared === null) return;
  if (declared === REDUCER_REF) {
    checkReducerRef(e, sym, errors, ctx, code);
    return;
  }
  const d = unaliasType(declared, sym);
  if (d === null || d.kind === "TypeRef") {
    // Opaque: a type written here that resolves to nothing is reported where it is written, and
    // that report is the literal's too. `?` is a type nothing decided, which declares none.
    if (d?.name !== "?") judgedLiteral(e, sym);
    return;
  }

  if (e.kind !== "IfExpr" && e.kind !== "LetIn" && e.kind !== "MatchExpr") {
    const held = heldBeside(unaliasType(inferType(e, sym, ctx), sym), d);
    if (held) {
      checkAgainst(e, held, sym, errors, ctx, options);
      return;
    }
  }

  const mismatch = (at: Expr, actual: TypeExpr): void => {
    pushMismatch(
      errors,
      code,
      `Expected ${typeToString(declared)} but got ${typeToString(actual)}${unionHint(d, at, actual, sym)}`,
      at.pos,
    );
  };
  if (e.kind === "MapLit") sym.judgedMapLiterals.add(e);

  if (d.kind === "TypeApp" && (d.name === "List" || d.name === "Set") && e.kind === "ListLit") {
    if (d.name === "Set") e.asSet = true;
    sym.judgedJoins.add(e);
    for (const item of e.items) checkAgainst(item, d.args[0] ?? null, sym, errors, ctx, { code });
    return;
  }
  if (d.kind === "TypeApp" && d.name === "Tuple" && e.kind === "TupleLit") {
    // Items are left unknown, so `assignable` compares the length alone: a literal meets the
    // same length rule as a tuple-typed value.
    const shape = container(
      "Tuple",
      e.items.map((it) => unknownType(it.pos)),
      e.pos,
    );
    if (!assignable(shape, declared, sym)) {
      pushMismatch(
        errors,
        code,
        `Expected ${typeToString(declared)} but got a tuple of ${e.items.length} item(s)`,
        e.pos,
      );
      return;
    }
    for (let i = 0; i < e.items.length; i++) {
      checkAgainst(e.items[i] as Expr, d.args[i] ?? null, sym, errors, ctx, { code });
    }
    return;
  }
  if (e.kind === "MapLit" && e.entries.length === 0) {
    // `{}` is the empty Map, Set and record at once, so the declared type decides. Against a
    // record type it is a record literal that names none of its fields.
    if (d.kind === "TypeRecord") {
      const none = { kind: "RecordLit" as const, fields: [], pos: e.pos };
      checkRecordLit(none, d, sym, errors, ctx, code, omittable);
    } else if (refusesEmptyBraces(d)) {
      pushMismatch(
        errors,
        code,
        `Expected ${typeToString(declared)} but got ${EMPTY_BRACES}${variantForType(d, (t) => !refusesEmptyBraces(unaliasType(t, sym) ?? t), sym)}`,
        e.pos,
      );
    }
    return;
  }
  if (d.kind === "TypeApp" && d.name === "Map" && e.kind === "MapLit") {
    sym.judgedJoins.add(e);
    for (const ent of e.entries) {
      checkAgainst(ent.key, d.args[0] ?? null, sym, errors, ctx, { code });
      checkAgainst(ent.value, d.args[1] ?? null, sym, errors, ctx, { code });
    }
    return;
  }
  if (d.kind === "TypeRecord" && e.kind === "RecordLit") {
    checkRecordLit(e, d, sym, errors, ctx, code, omittable);
    return;
  }
  if (e.kind === "Variant") {
    if (readsCapitalisedName(e, sym, ctx)) return;
    checkVariantAgainst(e, d, declared, sym, errors, ctx, code);
    return;
  }
  if (e.kind === "IfExpr") {
    sym.judgedJoins.add(e);
    checkAgainst(e.consequent, declared, sym, errors, ctx, options);
    checkAgainst(e.alternate, declared, sym, errors, ctx, options);
    return;
  }
  if (e.kind === "LetIn") {
    // The body is the value that lands here, read with the name bound.
    const scope = letInScope(e, sym, ctx);
    checkAgainst(e.body, declared, sym, errors, scope, options);
    return;
  }
  if (e.kind === "MatchExpr") {
    sym.judgedJoins.add(e);
    const scrutType = matchedType(inferType(e.scrutinee, sym, ctx), e.arms, sym);
    for (const arm of e.arms) {
      const scope = armScope(arm, scrutType, sym, ctx);
      checkAgainst(arm.body, declared, sym, errors, scope, options);
    }
    return;
  }
  if (e.kind === "MethodCall" && readsFragmentThere(e, declared, sym, errors, ctx, code)) return;
  const judged = judgedLiteral(e, sym);
  const imprecise =
    judged !== null && d.kind === "TypePrim" && d.name === "Int"
      ? intLiteralPrecision(judged.literal, judged.pos)
      : null;
  if (imprecise) {
    errors.push(imprecise);
    return;
  }

  const actual = inferType(e, sym, ctx);
  if (actual === null || !isKnown(actual, sym)) return;
  const want = omittable ? withoutOmitted(d, actual, sym, omittable) : declared;
  if (!fits(actual, want ?? declared, e.pos, sym, errors)) {
    mismatch(e, actual);
    return;
  }
  const skips = parseSkipsRefinement(e, d, sym, ctx);
  if (skips) {
    errors.push(skips);
    return;
  }
  const outside = domain && outsideDomain(e, domain);
  if (outside) pushMismatch(errors, code, outside, e.pos);
}

/** What the author of `e`, a value of type `actual` that the union `d` does not hold, likely meant. */
function unionHint(d: TypeExpr, e: Expr, actual: TypeExpr, sym: SymbolTable): string {
  const tag = e.kind === "Str" && d.kind === "TypeUnion" && payloadlessTag(d, e.value);
  if (tag) return `: the variant "${tag}" is written without quotes`;
  return variantForType(d, (t) => isValueOf(actual, t, sym), sym, typeToString(actual));
}

function payloadlessTag(d: TypeExpr & { kind: "TypeUnion" }, name: string): string | undefined {
  return d.variants.find((v) => v.name === name && v.payloads.length === 0)?.name;
}

/**
 * Whether the author of a value of type `actual` may have meant it as a `t`. Any `Text` fits the
 * library's `Email`, so a value that no declaration makes one is none.
 */
function isValueOf(actual: TypeExpr, t: TypeExpr, sym: SymbolTable): boolean {
  if (!assignable(actual, t, sym)) return false;
  const def = t.kind === "TypeRef" ? sym.types.get(t.name) : undefined;
  if (def?.body.kind !== "TypeNominal" || !STDLIB_TYPES.includes(def)) return true;
  return carriesNominal(actual, def.name, sym);
}

/**
 * Why the union `d` does not hold a value its author likely meant it to: one of its variants has no
 * payload and the name of a type that `holds` it. `spelled` is the value's own type, preferred.
 */
function variantForType(
  d: TypeExpr,
  holds: (type: TypeExpr) => boolean,
  sym: SymbolTable,
  spelled?: string,
): string {
  if (d.kind !== "TypeUnion") return "";
  const named = d.variants.filter((v) => {
    const type = v.payloads.length === 0 ? typeNamed(v.name, v.pos, sym) : null;
    return type !== null && holds(type);
  });
  const name = (named.find((v) => v.name === spelled) ?? named[0])?.name;
  if (name === undefined) return "";
  // Beside one more tag alone, a union is most often written for "a value, or none".
  const [other, ...more] = d.variants.filter((v) => v.name !== name);
  const maybe =
    other?.payloads.length === 0 && more.length === 0 && !typeNamed(other.name, other.pos, sym);
  return `: "${name}" in this union is a variant with no payload, not the type ${name} — to hold a value of that type, give the variant a payload, as in Of${name}(${name})${maybe ? `, or use Option(${name})` : ""}`;
}

/** The type `name` stands for on its own, a primitive or a declared type with no parameters. */
function typeNamed(name: string, pos: Pos, sym: SymbolTable): TypeExpr | null {
  if (isPrimTypeName(name)) return prim(name, pos);
  return sym.types.get(name)?.params.length === 0 ? { kind: "TypeRef", name, pos } : null;
}

/**
 * Reads the fragment of `call`, a `map`, `map-err` or `flat-map`, against the declared type it lands
 * in, as a list literal's items are read: each answer of a `map` or a `map-err` is what `declared`
 * holds there, and the answer of a `flat-map` is the value itself. `false`, with nothing read, for
 * any other method, and where the call does not fit there whatever its fragment answers (another
 * container, or another type argument the receiver decides), which is the call's own mismatch. A
 * program's own union that reads as an `Option` or a `Result` is that container, on either side.
 */
function readsFragmentThere(
  call: Expr & { kind: "MethodCall" },
  declared: TypeExpr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  code: MismatchCode,
): boolean {
  const recv = receiverBeside(inferType(call.receiver, sym, ctx), call, sym, ctx);
  const open = openResult(recv, call, sym);
  const there = containerRead(declared, sym);
  const [written] = call.args;
  if (open === null || there === null || written === undefined) return false;
  if (!fits(open.type, declared, call.pos, sym, errors)) return false;
  const body = fragmentBody(written, sym, ctx);
  const { scope } = bindFragment(recv, call, body, sym, ctx);
  if (open.at !== null) {
    checkAgainst(body, there.args[open.at] ?? null, sym, errors, scope, { code });
    return true;
  }
  // An answer that is no such container is reported where the fragment is checked, and not twice.
  const refused: KumikiError[] = [];
  checkAgainst(body, open.type, sym, refused, scope, { code });
  if (!hasError(refused)) {
    checkAgainst(body, declared, sym, errors, scope, { code });
  }
  return true;
}

/**
 * The number literal `e` is, or the one the signs before it negate (`-N` in `- -N`), recorded as
 * one a declared type reads: it is judged here, and not again where no type is declared.
 */
function judgedLiteral(e: Expr, sym: SymbolTable): { literal: NumberLiteral; pos: Pos } | null {
  let at = e;
  while (at.kind === "UnaryOp" && at.op === "-" && numberLiteral(at) === null) at = at.rhs;
  const literal = numberLiteral(at);
  if (literal === null) return null;
  sym.numberLiterals.judged.add(at);
  return { literal, pos: at.pos };
}

/**
 * A value domain a site puts on its literals: for a number or a `Text` literal, the message for one
 * it cannot take, or `null`. Asked of each literal that the value, an `if` branch, a `match` arm or
 * a `let … in` body yields, once its type is found right, so a literal is reported once; never of
 * the items of a list, tuple, map or record.
 */
export type LiteralDomain = {
  readonly number?: (literal: NumberLiteral) => string | null;
  readonly text?: (value: string) => string | null;
};

function outsideDomain(e: Expr, domain: LiteralDomain): string | null {
  if (e.kind === "Str") return domain.text?.(e.value) ?? null;
  const literal = numberLiteral(e);
  return literal && (domain.number?.(literal) ?? null);
}

function withoutOmitted(
  d: TypeExpr,
  actual: TypeExpr,
  sym: SymbolTable,
  omittable: Omittable,
): TypeExpr | null {
  const a = unaliasType(actual, sym);
  if (d.kind !== "TypeRecord" || a?.kind !== "TypeRecord") return null;
  const has = new Set(a.fields.map((f) => f.name));
  return { ...d, fields: d.fields.filter((f) => has.has(f.name) || !omittable(f)) };
}

function checkReducerRef(
  e: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  code: MismatchCode,
): void {
  if (e.kind === "Ref") return;
  const actual = inferType(e, sym, ctx);
  if (e.kind === "Wildcard" && actual === null) return;
  pushMismatch(
    errors,
    code,
    `Expected ${typeToString(REDUCER_REF)} but got ${actual ? typeToString(actual) : "an expression that is not a reducer name"}`,
    e.pos,
  );
}

/**
 * `.copy` is given the fields it replaces, which the parser reads as one record literal. The
 * lowering reads nothing else, so any other argument would leave the record as it was.
 */
export function checkCopyArgs(e: Expr & { kind: "MethodCall" }, errors: KumikiError[]): void {
  if (e.args.length === 1 && e.args[0]?.kind === "RecordLit") return;
  const got = e.args.length === 0 ? "none" : `${e.args.length} positional argument(s)`;
  errors.push({
    code: "E0213",
    kind: "call-arity-mismatch",
    message: `Method ".copy" takes the fields it replaces, as in .copy(done=true), but got ${got}`,
    pos: e.pos,
  });
}

export function checkRecordUpdate(
  e: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const patch = e.args[0];
  if (patch?.kind !== "RecordLit") return;
  const recv = unaliasType(inferType(e.receiver, sym, ctx), sym);
  if (recv?.kind !== "TypeRecord") return;
  for (const f of patch.fields) {
    const want = recordFieldType(recv, f.name);
    if (want === null) {
      errors.push({
        code: "E0215",
        kind: "unknown-record-field",
        message: `Record type has no field "${f.name}"`,
        pos: f.value.pos,
      });
      continue;
    }
    checkAgainst(f.value, want, sym, errors, ctx);
  }
}

/** Whether `e`, a literal of `type`, may leave `field` out, which codegen then fills. */
export function leavesOut(e: Expr & { kind: "RecordLit" }, type: TypeExpr, field: string): boolean {
  const may = fieldLeftOut(type);
  if (may !== field) return false;
  e.leftOut = may;
  return true;
}

function checkRecordLit(
  e: Expr & { kind: "RecordLit" },
  d: TypeExpr & { kind: "TypeRecord" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  code: MismatchCode,
  omittable?: Omittable,
): void {
  const given = new Set(e.fields.map((f) => f.name));
  for (const declaredField of d.fields) {
    if (given.has(declaredField.name) || omittable?.(declaredField)) continue;
    if (leavesOut(e, d, declaredField.name)) continue;
    errors.push({
      code: "E0214",
      kind: "missing-record-field",
      message: `Record literal is missing field "${declaredField.name}" of type ${typeToString(declaredField.type)}`,
      pos: e.pos,
    });
  }
  for (const f of e.fields) {
    const want = recordFieldType(d, f.name);
    if (want === null) {
      errors.push({
        code: "E0215",
        kind: "unknown-record-field",
        message: `Record type has no field "${f.name}"`,
        pos: f.value.pos,
      });
      continue;
    }
    checkAgainst(f.value, want, sym, errors, ctx, { code });
  }
}

/** The payloads `d` gives the variant `tag`, `null` where it is no union. */
export function declaredPayloads(
  d: TypeExpr,
  tag: string,
  pos: Pos,
): readonly TypeExpr[] | "unknown-tag" | null {
  if (d.kind === "TypeUnion") {
    return d.variants.find((v) => v.name === tag)?.payloads ?? "unknown-tag";
  }
  if (d.kind === "TypeApp" && d.name === "Option") {
    if (tag === "None") return [];
    return tag === "Some" ? [d.args[0] ?? unknownType(pos)] : "unknown-tag";
  }
  if (d.kind === "TypeApp" && d.name === "Result") {
    if (tag === "Ok") return [d.args[0] ?? unknownType(pos)];
    return tag === "Err" ? [d.args[1] ?? unknownType(pos)] : "unknown-tag";
  }
  return null;
}

function checkVariantAgainst(
  e: Expr & { kind: "Variant" },
  d: TypeExpr,
  declared: TypeExpr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  code: MismatchCode,
): void {
  const payloads = declaredPayloads(d, e.name, e.pos);
  // A type that is no union names no tags, so a tag no union declares is not judged here: left
  // unmarked, `checkExpr`'s undefined-variant report stands. No tag fits the type either, so the
  // report carries it for `kumiki fix`.
  if (payloads === null && !sym.constructorTags.has(e.name)) {
    sym.tagsInUntaggedTypes.set(e, typeToString(declared));
    return;
  }
  sym.judgedVariants.add(e);
  if (payloads === null) {
    // The declared type is not a union at all — `slot n : Int = Idle`.
    pushMismatch(
      errors,
      code,
      `Expected ${typeToString(declared)} but got variant "${e.name}"`,
      e.pos,
    );
    return;
  }
  if (payloads === "unknown-tag") {
    const own = inferType(e, sym, ctx);
    errors.push({
      code: "E0216",
      kind: "unknown-variant",
      message: `Variant "${e.name}" is not a member of type "${typeToString(declared)}"${own ? unionHint(d, e, own, sym) : ""}`,
      pos: e.pos,
    });
    return;
  }
  if (payloads.length !== e.payload.length) {
    errors.push({
      code: "E0213",
      kind: "call-arity-mismatch",
      message: `Variant "${e.name}" carries ${payloads.length} payload(s) but got ${e.payload.length}`,
      pos: e.pos,
    });
    return;
  }
  e.payload.forEach((p, i) => {
    checkAgainst(p, payloads[i] ?? null, sym, errors, ctx, { code });
  });
}

/**
 * The type a `.get` step reaches in `t`, an unaliased receiver: an `Option`'s or a `Result`'s
 * payload, or that of the `Option` or `Result` a program's own union reads as. `null` where `.get`
 * is no step into a payload.
 */
export function unwrappedType(t: TypeExpr, sym: SymbolTable): TypeExpr | null {
  return payloadType(unionAsTagReceiver(t, sym) ?? t);
}

/** An `Option`'s or a `Result`'s payload type. A union is read as one by {@link unwrappedType}. */
function payloadType(t: TypeExpr): TypeExpr | null {
  if (t.kind !== "TypeApp") return null;
  if (t.name !== "Option" && t.name !== "Result") return null;
  return t.args[0] ?? null;
}

/**
 * The name an arity message gives the receiver `recv`, an `Option`, `Result`, `Map` or `List`: a
 * union read as one of them is named as the program wrote it, a named type by its name alone.
 */
function arityReceiverName(
  raw: TypeExpr | null,
  read: TypeExpr | null,
  recv: TypeExpr & { kind: "TypeApp" },
): string {
  const named = read !== null && raw !== null ? raw : recv;
  return named.kind === "TypeRef" || named.kind === "TypeApp" ? named.name : typeToString(named);
}

export function checkGetOrArity(
  e: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const raw = inferType(e.receiver, sym, ctx);
  // A program's own union takes the argument count of the Option or Result it reads as.
  const read = unionAsTagReceiver(raw, sym);
  const recv = read ?? unaliasType(raw, sym);
  const isMap = recv?.kind === "TypeApp" && recv.name === "Map";
  const unwraps = recv?.kind === "TypeApp" && (recv.name === "Option" || recv.name === "Result");

  if (recv?.kind === "TypeApp" && (isMap || unwraps)) {
    const want = isMap ? 2 : 1;
    if (e.args.length === want) return;

    const taken = isMap ? "(key, default)" : "(default)";
    const other = isMap
      ? '".get-or(default)" is the "Option" / "Result" reading'
      : '".get-or(key, default)" is the "Map" reading';
    const name = arityReceiverName(raw, read, recv);
    errors.push({
      code: "E0213",
      kind: "call-arity-mismatch",
      message: `Method ".get-or" on "${name}" expects ${want} argument(s) ${taken} but got ${e.args.length} — ${other}`,
      pos: e.pos,
    });
    return;
  }

  if (e.args.length > 2) {
    errors.push({
      code: "E0213",
      kind: "call-arity-mismatch",
      message: `Method ".get-or" expects 1 argument(s) (default) or 2 (key, default) but got ${e.args.length} — no receiver has a reading that takes more`,
      pos: e.pos,
    });
  }
}

export function checkGetArity(
  e: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const raw = inferType(e.receiver, sym, ctx);
  // A program's own union takes the argument count of the Option or Result it reads as.
  const read = unionAsTagReceiver(raw, sym);
  const recv = read ?? unaliasType(raw, sym);
  const keyed = recv?.kind === "TypeApp" && (recv.name === "Map" || recv.name === "List");
  const unwraps = recv?.kind === "TypeApp" && (recv.name === "Option" || recv.name === "Result");

  if (recv?.kind === "TypeApp" && (keyed || unwraps)) {
    if (e.args.length === (keyed ? 1 : 0)) return;
    const name = arityReceiverName(raw, read, recv);
    const message = keyed
      ? `Method ".get" on "${name}" expects 1 argument (${
          recv.name === "Map" ? "key" : "index"
        }) but got ${e.args.length} — ".get" with no arguments is the "Option" / "Result" reading`
      : `Method ".get" on "${name}" takes no arguments and unwraps, but got ${e.args.length} — ".get(key)" is the "Map" reading and ".get(index)" the "List" one`;
    errors.push({ code: "E0213", kind: "call-arity-mismatch", message, pos: e.pos });
    return;
  }

  if (e.args.length > 1) {
    errors.push({
      code: "E0213",
      kind: "call-arity-mismatch",
      message: `Method ".get" takes no arguments or one, but got ${e.args.length} — no receiver has a reading that takes more`,
      pos: e.pos,
    });
  }
}

/**
 * A bare `recv.get` is the zero-argument `.get()`, a field access only because it is written
 * without parentheses, so it is held to the count its receiver takes as that call is.
 */
export function checkBareGetArity(
  e: Expr & { kind: "FieldAccess" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const call: Expr & { kind: "MethodCall" } = {
    kind: "MethodCall",
    receiver: e.base,
    method: "get",
    args: [],
    pos: e.pos,
  };
  checkGetArity(call, sym, errors, ctx);
}

export function getOrResultType(recv: TypeExpr | null, argCount: number): TypeExpr | null {
  if (recv?.kind !== "TypeApp") return null;
  if (recv.name === "Map") return argCount === 2 ? (recv.args[1] ?? null) : null;
  return argCount === 1 ? payloadType(recv) : null;
}

export function lvalueType(lv: Lvalue, sym: SymbolTable): TypeExpr | null {
  if (lv.kind === "LSlot") return sym.slots.get(lv.name)?.type ?? null;
  const raw = lvalueType(lv.base, sym);
  if (lv.kind === "LIndex") {
    const step = indexStep(raw, sym);
    return step.kind === "place" ? step.type : null;
  }
  const base = unaliasType(raw, sym);
  if (!base) return null;
  if (base.kind === "TypeRecord") return recordFieldType(base, lv.field);
  // A program's own union is written through as the Option or Result it reads as.
  if (lv.field === "get") return unwrappedType(base, sym);
  return null;
}

// One answer for every question asked of an index step, in a read or on the left of `:=`: does it
// name a place, what is its key checked against, and what type does it hold. It takes the
// receiver's type as written and unaliases it here, so every caller asks about the same type.
/**
 * What an index into `raw` is: in a List or a Map, a place of type `type` whose index is checked
 * against `key`, the same in a read as in a write. `key` is `null` when the key type names nothing.
 */
export type IndexStep =
  | { kind: "place"; key: TypeExpr | null; type: TypeExpr }
  | { kind: "no-place"; raw: TypeExpr; base: TypeExpr }
  | { kind: "undecidable" };

export function indexStep(raw: TypeExpr | null, sym: SymbolTable): IndexStep {
  const base = unaliasType(raw, sym);
  if (raw === null || base === null || base.kind === "TypeRef") return { kind: "undecidable" };
  if (base.kind === "TypeApp" && base.name === "List") {
    const [type] = base.args;
    return type ? { kind: "place", key: prim("Int", base.pos), type } : { kind: "undecidable" };
  }
  if (base.kind === "TypeApp" && base.name === "Map") {
    const [key, type] = base.args;
    if (!type) return { kind: "undecidable" };
    return { kind: "place", key: key && !namesNothing(key, sym) ? key : null, type };
  }
  return { kind: "no-place", raw, base };
}

/** An index step, in a read or on the left of `:=`; `raw` is the receiver's type as written. */
export function checkIndexStep(
  raw: TypeExpr | null,
  index: Expr,
  side: "read" | "write",
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const step = indexStep(raw, sym);
  if (step.kind === "place" && step.key) checkAgainst(index, step.key, sym, errors, ctx);
  if (step.kind !== "no-place") return;
  if (side === "write") {
    checkIndexIsPlace(step, { index, pos }, "assign", sym, errors, ctx);
    return;
  }
  const refused = readRefusal(step, index, pos, sym, ctx);
  if (refused !== null) errors.push(refused);
}

/**
 * The field a `Text` literal key into a value with no places reads: a record's or a `File`'s, with
 * `type` `null` where it names none. `null` for any other key, and for any other receiver.
 */
export function fieldAtKey(
  base: TypeExpr,
  index: Expr,
): { name: string; type: TypeExpr | null } | null {
  if (index.kind !== "Str") return null;
  const name = index.value;
  if (base.kind === "TypeRecord") return { name, type: recordFieldType(base, name) };
  if (base.kind !== "TypePrim" || !hasFields(base.name)) return null;
  return { name, type: primFieldType(base.name, name) };
}

/** Why a read through an index into a value with no places is refused, or `null` where it is not. */
function readRefusal(
  { raw, base }: IndexStep & { kind: "no-place" },
  index: Expr,
  pos: Pos,
  sym: SymbolTable,
  ctx: Ctx,
): KumikiError | null {
  const field = fieldAtKey(base, index);
  if (field !== null)
    return field.type === null ? undefFieldError(raw, base, field.name, pos, sym) : null;
  const into = `Cannot read through an index into "${typeToString(raw)}"`;
  if (base.kind === "TypeRecord") {
    // A computed `Text` key may name any field, so it reads a value of no type; any other key names none.
    const key = inferType(index, sym, ctx);
    if (key === null || !isKnown(key, sym) || isPrimNamed(key, sym, "Text")) return null;
    return {
      code: "E0238",
      kind: "unindexable-read",
      message: `${into}: a key names a field of a record by its Text, but this key is ${typeToString(key)}`,
      pos,
    };
  }
  return isSet(base)
    ? {
        code: "E0232",
        kind: "index-into-set",
        message: `${into}: a Set has members, not places — use .has`,
        pos,
      }
    : {
        code: "E0238",
        kind: "unindexable-read",
        message: `${into}: an index names a place only in a Map or a List`,
        pos,
      };
}

/** An index step a write goes through, on the left of `:=` or in a `bind=` target. */
export function checkIndexIsPlace(
  step: IndexStep,
  at: { index: Expr; pos: Pos },
  verb: "assign" | "bind",
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (step.kind !== "no-place") return;
  // A bound control reads its target before it writes it, and that read is the one report.
  if (verb === "bind" && readRefusal(step, at.index, at.pos, sym, ctx) !== null) return;
  errors.push({
    code: "E0602",
    kind: "unassignable-member",
    message: noPlaceMessage(step, at.index, verb),
    pos: at.pos,
  });
}

function isSet(base: TypeExpr): boolean {
  return base.kind === "TypeApp" && base.name === "Set";
}

function noPlaceMessage(
  step: IndexStep & { kind: "no-place" },
  index: Expr,
  verb: "assign" | "bind",
): string {
  const { raw, base } = step;
  const into = `Cannot ${verb} through an index into "${typeToString(raw)}"`;
  if (isSet(base)) return `${into}: a Set has members, not places — use .add / .remove / .toggle`;
  const field = fieldAtKey(base, index);
  const fix = field?.type ? ` — write the field step ".${field.name}"` : "";
  return `${into}: an index names a place only in a Map or a List${fix}`;
}

/** A type name that resolves to nothing is E0117 where it is written, and judges no value. */
function namesNothing(t: TypeExpr, sym: SymbolTable): boolean {
  return (t.kind === "TypeApp" || t.kind === "TypeRef") && !isKnownTypeName(t.name, sym);
}

/** E0104 for a refetch of an effect whose policy keeps nothing that one would pass over. */
export function refetchErrors(effect: string, sym: SymbolTable, pos: Pos): KumikiError[] {
  if (sym.effects.get(effect)?.policy?.kind === "PolShare") return [];
  return [
    {
      code: "E0104",
      kind: "undef-effect",
      message: `"${effect}.refetch" exists only where effect "${effect}" has policy=share: write "${effect}"`,
      pos,
    },
  ];
}

export function checkEmitTarget(
  {
    effect,
    args,
    refetch = false,
    effectPos: pos,
  }: Pick<Emitted, "effect" | "args" | "effectPos"> & Partial<Pick<Emitted, "refetch">>,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const input = effectInput(effect, sym);
  if (!input) {
    errors.push({
      code: "E0104",
      kind: "undef-effect",
      message: `Reference to undefined effect "${effect}"`,
      pos,
    });
    return;
  }
  if (refetch) errors.push(...refetchErrors(effect, sym, pos));
  const { cap, inType, omittable } = input;
  if (args[0]) declareFolds(args[0], inType, sym);
  const required = cap === null ? undefined : requiredCapability(cap, sym);
  if (required !== undefined && ctx.capsAvailable && !ctx.capsAvailable.has(required)) {
    errors.push({
      code: "E0301",
      kind: "missing-capability",
      message: `Effect "${effect}" requires capability "${required}" which is not declared in app.caps`,
      pos,
      ...(required === cap ? {} : { followsFrom: "E0302" }),
    });
  }
  const arity = emitArityError(effect, inType, args.length, sym, pos);
  if (arity) {
    errors.push(arity);
    return;
  }
  const arg = args[0];
  if (!arg) return;
  if (isPrimNamed(inType, sym, "EffectId")) {
    const actual = inferType(arg, sym, ctx);
    if (actual && !isPrimNamed(actual, sym, "EffectId")) {
      errors.push({
        code: "E0202",
        kind: "emit-arg-type-mismatch",
        message: `emit "${effect}" expects an EffectId argument`,
        pos,
      });
    }
    return;
  }
  checkAgainst(arg, inType, sym, errors, ctx, { code: "E0202", omittable });
  if (cap !== null && !sym.effects.get(effect)?.mapRequest) {
    checkEmittedRequest(arg, effect, cap, sym, errors, ctx);
    const declared = sym.effects.get(effect);
    if (declared) {
      checkEmittedDecodes(arg, declared, sym, errors, ctx);
      noteTypedRead(arg, declared, sym, ctx);
    }
  }
}

/** An emit takes one argument, or none when its effect's `in=` is `Unit`; any other count is E0213. */
/** `cap`, or the one capability that it misspells. */
function requiredCapability(cap: string, { capabilities }: SymbolTable): string | undefined {
  if (capabilities.has(cap)) return cap;
  const { names } = meantBy(cap, "capability", capabilities);
  return names.length === 1 ? names[0] : undefined;
}

export function emitArityError(
  effect: string,
  inType: TypeExpr,
  got: number,
  sym: SymbolTable,
  pos: Pos,
): KumikiError | undefined {
  const wants = declaresNoInput(inType, sym) ? 0 : 1;
  if (got === wants) return undefined;
  return {
    code: "E0213",
    kind: "call-arity-mismatch",
    message: `Effect "${effect}" expects ${wants} argument(s) but got ${got}`,
    pos,
  };
}

export type Omittable = (field: { readonly name: string; readonly type: TypeExpr }) => boolean;

export function effectInput(
  name: string,
  sym: SymbolTable,
): { cap: string | null; inType: TypeExpr; omittable: Omittable | undefined } | undefined {
  const eff = sym.effects.get(name);
  if (eff) return { cap: eff.cap, inType: eff.inType, omittable: undefined };
  const builtin = BUILTIN_EFFECTS.get(name);
  if (!builtin) return undefined;
  return {
    cap: builtin.cap,
    inType: builtin.inType,
    omittable: (f) => Object.hasOwn(builtin.defaults, f.name),
  };
}
