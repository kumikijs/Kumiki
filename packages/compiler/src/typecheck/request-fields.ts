import { nearestName } from "@kumikijs/runtime/text-distance";
import { isStream } from "../answers.ts";
import { assignable, isOpaque, recordFieldType, typeToString, unaliasType } from "../assignable.ts";
import type { EffectDef, Expr, Pos, TypeExpr } from "../ast.ts";
import {
  declaresNoInput,
  type RequestField,
  type RequestSchema,
  requestSchema,
  requestType,
  requestValue,
} from "../capabilities.ts";
import { checkAgainst } from "./against.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { letInScope, type MismatchCode, pushMismatch } from "./expr.ts";
import { declareFolds } from "./fold-place.ts";
import { inferType, isPrimNamed } from "./infer.ts";
import { checkRequestTarget } from "./path-params.ts";
import { armScope, matchedType } from "./patterns.ts";

/** The schema of a request of `eff` whose literal names `names`. */
const schemaOf = (
  eff: EffectDef,
  names: readonly string[],
  sym: SymbolTable,
): RequestSchema | undefined => requestSchema(eff.cap, names, isStream(eff, sym));

type FieldType = (TypeExpr & { kind: "TypeRecord" })["fields"][number];
export type Named = { readonly name: string; readonly pos: Pos; readonly value: Expr };

/**
 * Each expression `e` may end in, through the branches of an `if` or `match` and the body of a
 * `let`, with the scope it is read in, so a name a `let` or a `match` arm binds has its type there.
 */
export function forEachEnd(
  e: Expr,
  sym: SymbolTable,
  ctx: Ctx,
  visit: (end: Expr, ctx: Ctx) => void,
): void {
  switch (e.kind) {
    case "IfExpr":
      forEachEnd(e.consequent, sym, ctx, visit);
      forEachEnd(e.alternate, sym, ctx, visit);
      return;
    case "LetIn":
      forEachEnd(e.body, sym, letInScope(e, sym, ctx), visit);
      return;
    case "MatchExpr": {
      const scrutType = matchedType(inferType(e.scrutinee, sym, ctx), e.arms, sym);
      for (const arm of e.arms)
        forEachEnd(arm.body, sym, armScope(arm, scrutType, sym, ctx), visit);
      return;
    }
    default:
      visit(e, ctx);
  }
}

type RequestLiteral = { readonly named: readonly Named[]; readonly whole: boolean };

/**
 * The fields a record or map literal names, and whether they are all it has: a map's key may be
 * computed. `undefined` for any other expression.
 */
export function namedFields(e: Expr): RequestLiteral | undefined {
  if (e.kind === "RecordLit") return { named: e.fields, whole: true };
  if (e.kind !== "MapLit") return undefined;
  const named = e.entries.flatMap((ent) =>
    ent.key.kind === "Str" ? [{ name: ent.key.value, pos: ent.key.pos, value: ent.value }] : [],
  );
  return { named, whole: named.length === e.entries.length };
}

/**
 * Each record or map literal that lands in the request `e` builds. A request computed any other way
 * (a `fn` call, a slot, `$1`) has its fields decided at run time.
 */
export function forEachLiteral(
  e: Expr,
  sym: SymbolTable,
  ctx: Ctx,
  visit: (named: readonly Named[], ctx: Ctx, whole: boolean) => void,
): void {
  forEachEnd(e, sym, ctx, (end, scope) => {
    const literal = namedFields(end);
    if (literal) visit(literal.named, scope, literal.whole);
  });
}

/** The calls a value is, as written or as a branch it ends in; one a name holds is run time's. */
export function writtenCalls(value: Expr): readonly (Expr & { kind: "Call" })[] {
  switch (value.kind) {
    case "Call":
      return [value];
    case "IfExpr":
      return [...writtenCalls(value.consequent), ...writtenCalls(value.alternate)];
    case "LetIn":
      return writtenCalls(value.body);
    case "MatchExpr":
      return value.arms.flatMap((arm) => writtenCalls(arm.body));
    default:
      return [];
  }
}

function refuseCalls(
  field: RequestField,
  value: Expr,
  errors: KumikiError[],
  code: MismatchCode,
): void {
  const { refused } = field;
  if (!refused) return;
  for (const call of writtenCalls(value)) {
    if (!refused.calls.includes(call.callee)) continue;
    pushMismatch(
      errors,
      code,
      `Expected ${refused.takes} but got ${call.callee}: ${refused.why}`,
      call.pos,
    );
  }
}

const quotedList = (names: readonly string[]): string => names.map((n) => `"${n}"`).join(" or ");

/** E0309, for a request that lacks a field its capability's handler needs; `why` says which. */
function refuseIncomplete(
  eff: EffectDef,
  { request, fields }: RequestSchema,
  why: string,
  pos: Pos,
  errors: KumikiError[],
): void {
  const needs = fields
    .filter((f) => f.needed)
    .map((f) => `${f.name}: ${f.type ? typeToString(f.type) : "T"}`);
  errors.push({
    code: "E0309",
    kind: "incomplete-request",
    message:
      `effect "${eff.name}" with cap=${eff.cap} makes an incomplete request: ${why} — the ` +
      `${request} needs {${needs.join(", ")}}`,
    pos,
  });
}

/** Whether every request has a url to go to without naming one: the app's `base-url`. */
const hasBaseUrl = ({ app }: SymbolTable): boolean => {
  const base = app?.http?.baseUrl;
  return base !== undefined && !(base.kind === "Str" && base.value === "");
};

/** The fields the handler needs that `names`, those a request has, leaves out. */
const lacking = (schema: RequestSchema, names: readonly string[], sym: SymbolTable): string[] =>
  schema.fields
    .filter((f) => f.needed && !names.includes(f.name) && !(f.name === "url" && hasBaseUrl(sym)))
    .map((f) => f.name);

/** Whether `type` is a `Map`, which runs as the object a record does, that may hold `fields`. */
function mayHoldFields(
  type: TypeExpr | null,
  fields: readonly RequestField[],
  sym: SymbolTable,
): boolean {
  if (type?.kind !== "TypeApp" || type.name !== "Map") return false;
  const [keys, values] = type.args;
  return (
    mayBeText(keys, sym) &&
    fields.every((f) => !f.needed || !f.type || assignable(values ?? null, f.type, sym))
  );
}

/**
 * A request known by its type alone, such as an effect's input or what a `fn` returns: it has each
 * field its handler needs, and `mismatch` is told of one it holds under another type. A type nothing
 * is known of is left to the handler.
 */
function checkRequestType(
  type: TypeExpr | null,
  { subject, pos }: { subject: string; pos: Pos },
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
  mismatch: (got: TypeExpr, takes: TypeExpr, field?: FieldType) => void,
): void {
  if (type === null || isOpaque(type, sym)) return;
  const known = unaliasType(type, sym);
  const held = known?.kind === "TypeRecord" ? known.fields : [];
  const names = held.map((f) => f.name);
  const schema = schemaOf(eff, names, sym);
  if (!schema) return;
  const missing = lacking(schema, names, sym);
  if (missing.length > 0 && !mayHoldFields(known, schema.fields, sym)) {
    const why = `${subject} is ${typeToString(type)}, which has no field ${quotedList(missing)}`;
    refuseIncomplete(eff, schema, why, pos, errors);
  }
  if (missing.length === 0 && known && !STORAGE_WRITES.has(eff.cap) && !runsAsRequest(known)) {
    mismatch(type, requestType(schema));
  }
  for (const field of held) {
    const takes = schema.fields.find((f) => f.name === field.name)?.type;
    if (takes && !assignable(field.type, takes, sym)) mismatch(field.type, takes, field);
  }
}

/** To be called before `e`, the `map-request` of `eff`, is checked itself. */
export function declareRequestFolds(e: Expr, eff: EffectDef, sym: SymbolTable, ctx: Ctx): void {
  forEachLiteral(e, sym, ctx, (named) => {
    const schema = schemaOf(
      eff,
      named.map((n) => n.name),
      sym,
    );
    for (const { name, value } of named) {
      const field = schema?.fields.find((f) => f.name === name);
      declareFolds(value, field?.type ?? null, sym);
    }
  });
}

/**
 * A type may hold more than the request, for a reducer to read back. But where the handler needs no
 * field, nothing else tells a misspelt one, so a name close to a field that `type` lacks is E0215.
 */
function refuseMisspelt(
  eff: EffectDef,
  type: TypeExpr & { kind: "TypeRecord" },
  at: (field: FieldType) => Pos,
  errors: KumikiError[],
): void {
  const names = type.fields.map((f) => f.name);
  const schema = requestSchema(eff.cap, names);
  if (!schema || STORAGE_WRITES.has(eff.cap) || schema.fields.some((f) => f.needed)) return;
  const accepted = schema.fields.map((f) => f.name);
  const lacks = accepted.filter((name) => !names.includes(name));
  for (const field of type.fields) {
    if (accepted.includes(field.name) || nearestName(field.name, lacks) === null) continue;
    refuseUnknown(schema, field.name, at(field), errors);
  }
}

/** Whether a value of `type` has fields for a handler to read, or says that the request has none. */
const runsAsRequest = (type: TypeExpr): boolean =>
  type.kind === "TypeRecord" ||
  (type.kind === "TypeApp" && type.name === "Map") ||
  (type.kind === "TypePrim" && type.name === "Unit");

/** E0215, for a field `name` that no request of `schema` has. */
function refuseUnknown(
  { request, fields }: RequestSchema,
  name: string,
  pos: Pos,
  errors: KumikiError[],
): void {
  const names = fields.map((f) => f.name);
  const nearest = nearestName(name, names);
  const hint = nearest === null ? "" : ` — did you mean "${nearest}"?`;
  errors.push({
    code: "E0215",
    kind: "unknown-record-field",
    message: `The ${request} has no field "${name}"${hint} (accepted: ${names.join(", ")})`,
    pos,
  });
}

/** The request a `map-request` builds, held to the fields its capability has and their rules. */
export function checkRequestFields(
  e: Expr,
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const value = requestValue(eff.cap);
  forEachEnd(e, sym, ctx, (end, scope) => {
    if (value) {
      checkAgainst(end, value, sym, errors, scope);
      return;
    }
    const literal = namedFields(end);
    if (literal) checkRequestLiteral(literal, end.pos, eff, sym, errors, scope);
    else {
      const at = { subject: "its map-request", pos: end.pos };
      checkRequestType(inferType(end, sym, scope), at, eff, sym, errors, (got, takes, field) =>
        pushMismatch(
          errors,
          "E0201",
          `Expected ${typeToString(takes)} but got ${typeToString(got)}: it is the ${field ? `"${field.name}" of the ` : ""}${eff.cap} request effect "${eff.name}"'s map-request builds`,
          end.pos,
        ),
      );
    }
  });
}

// Each literal is held to its own schema: whether it names `key` decides `indexed.read`'s.
function checkRequestLiteral(
  { named, whole }: RequestLiteral,
  at: Pos,
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const written = named.map((n) => n.name);
  const schema = schemaOf(eff, written, sym);
  if (!schema) return;
  checkRequestTarget(eff.name, eff.cap, named, sym, errors);
  let unknown = false;
  for (const { name, pos, value } of named) {
    const field = schema.fields.find((f) => f.name === name);
    if (field) {
      if (field.type) checkAgainst(value, field.type, sym, errors, ctx);
      refuseCalls(field, value, errors, "E0201");
      continue;
    }
    unknown = true;
    refuseUnknown(schema, name, pos, errors);
  }
  // E0215 lists the fields the request has, so one it reported is not reported as missing too.
  const missing = lacking(schema, written, sym);
  if (whole && !unknown && missing.length > 0) {
    refuseIncomplete(eff, schema, `its map-request names no ${quotedList(missing)}`, at, errors);
  }
}

/**
 * An emit's argument to an effect with no `map-request`, which goes to the handler as the request.
 * The input's declared type has judged its fields already; what is left is the rules a type does
 * not spell.
 */
export function checkEmittedRequest(
  arg: Expr,
  effect: string,
  cap: string,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (requestSchema(cap, []) === undefined) return;
  forEachLiteral(arg, sym, ctx, (named) => {
    checkRequestTarget(effect, cap, named, sym, errors);
    const names = named.map((n) => n.name);
    const eff = sym.effects.get(effect);
    const schema = eff ? schemaOf(eff, names, sym) : requestSchema(cap, names);
    for (const { name, value } of named) {
      const field = schema?.fields.find((f) => f.name === name);
      if (field) refuseCalls(field, value, errors, "E0202");
    }
  });
}

/** The input an effect with no `map-request` declares, which is the request the handler is handed. */
export function checkDeclaredRequest(
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  if (eff.mapRequest) return;
  const at = { subject: "its input", pos: eff.inType.pos };
  // Through an alias, at the name the effect writes rather than in a definition it shares.
  const posOf = (field?: FieldType): Pos =>
    field && eff.inType.kind === "TypeRecord" ? field.type.pos : eff.inType.pos;
  const mismatch = (type: TypeExpr, takes: TypeExpr, field?: FieldType): void =>
    pushMismatch(
      errors,
      "E0201",
      `Expected ${typeToString(takes)} but got ${typeToString(type)}: with no map-request, effect "${eff.name}"'s input is the ${eff.cap} request`,
      posOf(field),
    );
  const value = requestValue(eff.cap);
  if (value && !assignable(eff.inType, value, sym)) mismatch(eff.inType, value);
  checkRequestType(eff.inType, at, eff, sym, errors, mismatch);
  const input = unaliasType(eff.inType, sym);
  if (input?.kind === "TypeRecord") refuseMisspelt(eff, input, posOf, errors);
}

const STORAGE_WRITES: ReadonlySet<string> = new Set(["storage.write", "session.write"]);

/**
 * What the `storage.write` and `session.write` handlers take is a record with a `Text` under `key`,
 * or nothing at all, from an effect that neither takes an input nor builds a request. They fail on
 * every other request.
 */
function refuseStorageWrite(eff: EffectDef, why: string, pos: Pos, errors: KumikiError[]): void {
  errors.push({
    code: "E0308",
    kind: "not-a-storage-write",
    message:
      `effect "${eff.name}" with cap=${eff.cap} is no write, remove or clear: ${why} — a write ` +
      "is {key: Text, value: T}, a remove is {key: Text}, and a clear is in=Unit with no map-request",
    pos,
  });
}

function mayBeText(type: TypeExpr | undefined, sym: SymbolTable): boolean {
  return type === undefined || isOpaque(type, sym) || isPrimNamed(type, sym, "Text");
}

/** Whether `type` is a `Map`, which runs as the object a record does, that may hold a `Text` key. */
function mayHoldTextKey(type: TypeExpr | null, sym: SymbolTable): boolean {
  if (type?.kind !== "TypeApp" || type.name !== "Map") return false;
  const [keys, values] = type.args;
  return mayBeText(keys, sym) && mayBeText(values, sym);
}

function checkStorageKey(
  type: TypeExpr | null,
  pos: Pos,
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  if (type === null || mayBeText(type, sym)) return;
  refuseStorageWrite(eff, `its key is ${typeToString(type)}, not Text`, pos, errors);
}

function checkStorageType(
  type: TypeExpr | null,
  request: string,
  pos: Pos,
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const record = unaliasType(type, sym);
  if (type === null || isOpaque(type, sym) || mayHoldTextKey(record, sym)) return;
  const key = record?.kind === "TypeRecord" ? recordFieldType(record, "key") : null;
  if (key !== null) checkStorageKey(key, pos, eff, sym, errors);
  else {
    const why = `${request} is ${typeToString(type)}, which has no field "key"`;
    refuseStorageWrite(eff, why, pos, errors);
  }
}

/** The input of a storage write with no `map-request`, which is the request, or a clear's `Unit`. */
export function checkStorageInput(eff: EffectDef, sym: SymbolTable, errors: KumikiError[]): void {
  if (!STORAGE_WRITES.has(eff.cap) || declaresNoInput(eff.inType, sym)) return;
  checkStorageType(eff.inType, "its input", eff.inType.pos, eff, sym, errors);
}

/** The request a storage write's `map-request`, `e`, builds, at each expression it may end in. */
export function checkStorageRequest(
  e: Expr,
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (!STORAGE_WRITES.has(eff.cap)) return;
  forEachEnd(e, sym, ctx, (end, scope) => {
    const literal = namedFields(end);
    if (literal === undefined) {
      checkStorageType(inferType(end, sym, scope), "its map-request", end.pos, eff, sym, errors);
      return;
    }
    const names = literal.named.map((n) => n.name);
    const key = literal.named.find((n) => n.name === "key");
    if (key) {
      checkStorageKey(inferType(key.value, sym, scope), key.value.pos, eff, sym, errors);
      return;
    }
    // E0215 has reported a field the request does not have, with the ones it does.
    const accepted = requestSchema(eff.cap, names)?.fields.map((f) => f.name) ?? [];
    if (literal.whole && names.every((n) => accepted.includes(n))) {
      refuseStorageWrite(eff, 'its map-request names no "key"', end.pos, errors);
    }
  });
}
