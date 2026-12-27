import { nearestName } from "@kumikijs/runtime/text-distance";
import { assignable, isOpaque, recordFieldType, typeToString, unaliasType } from "../assignable.ts";
import type { EffectDef, Expr, Pos, TypeExpr } from "../ast.ts";
import { declaresNoInput, type RequestField, requestSchema } from "../capabilities.ts";
import { checkAgainst } from "./against.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { letInScope, type MismatchCode, pushMismatch } from "./expr.ts";
import { inferType, isPrimNamed } from "./infer.ts";
import { armScope, matchedType } from "./patterns.ts";

export type Named = { readonly name: string; readonly pos: Pos; readonly value: Expr };

/**
 * Each expression `e` may end in, through the branches of an `if` or `match` and the body of a
 * `let`, with the scope it is read in, so a name a `let` or a `match` arm binds has its type there.
 */
function forEachEnd(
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

/**
 * The fields a record or map literal names, and whether they are all it has: a map's key may be
 * computed. `undefined` for any other expression.
 */
function namedFields(e: Expr): { named: readonly Named[]; whole: boolean } | undefined {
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

/** A `map-request`'s literal, held to the fields of the request it builds and their rules. */
export function checkRequestFields(
  e: Expr,
  cap: string,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  // Each literal is held to its own schema: whether it names `key` decides `indexed.read`'s.
  forEachLiteral(e, sym, ctx, (named, scope) => {
    const schema = requestSchema(
      cap,
      named.map((n) => n.name),
    );
    if (!schema) return;
    const { request, fields } = schema;
    const names = fields.map((f) => f.name);
    for (const { name, pos, value } of named) {
      const field = fields.find((f) => f.name === name);
      if (field) {
        if (field.type) checkAgainst(value, field.type, sym, errors, scope);
        refuseCalls(field, value, errors, "E0201");
        continue;
      }
      const nearest = nearestName(name, names);
      const hint = nearest === null ? "" : ` — did you mean "${nearest}"?`;
      errors.push({
        code: "E0215",
        kind: "unknown-record-field",
        message: `The ${request} has no field "${name}"${hint} (accepted: ${names.join(", ")})`,
        pos,
      });
    }
  });
}

/**
 * An emit's argument to an effect with no `map-request`, which goes to the handler as the request.
 * The input's declared type has judged its fields already; what is left is the rules a type does
 * not spell.
 */
export function checkEmittedRequest(
  arg: Expr,
  cap: string,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (requestSchema(cap, []) === undefined) return;
  forEachLiteral(arg, sym, ctx, (named) => {
    const schema = requestSchema(
      cap,
      named.map((n) => n.name),
    );
    for (const { name, value } of named) {
      const field = schema?.fields.find((f) => f.name === name);
      if (field) refuseCalls(field, value, errors, "E0202");
    }
  });
}

/**
 * The input an effect with no `map-request` declares is the request the handler is handed, so a
 * field it declares is held to the type the request gives that field.
 */
export function checkDeclaredRequest(
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  if (eff.mapRequest) return;
  const input = unaliasType(eff.inType, sym);
  if (input?.kind !== "TypeRecord") return;
  const schema = requestSchema(
    eff.cap,
    input.fields.map((f) => f.name),
  );
  if (!schema) return;
  for (const declared of input.fields) {
    const type = schema.fields.find((f) => f.name === declared.name)?.type;
    if (!type || assignable(declared.type, type, sym)) continue;
    pushMismatch(
      errors,
      "E0201",
      `Expected ${typeToString(type)} but got ${typeToString(declared.type)}: with no map-request, effect "${eff.name}"'s input is the ${eff.cap} request`,
      // Through an alias, at the name the effect writes rather than in a definition it shares.
      eff.inType.kind === "TypeRecord" ? declared.type.pos : eff.inType.pos,
    );
  }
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
