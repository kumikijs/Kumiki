import { assignable, typeToString, unaliasType } from "../assignable.ts";
import type { EffectDef, EventPattern, Expr, Pos, TypeExpr } from "../ast.ts";
import { policyKey } from "../ast.ts";
import {
  BUILTIN_EFFECTS,
  declaresNoInput,
  failsWithHttpError,
  failsWithMessage,
  failsWithText,
  MESSAGE_FAILURE,
  REDUCER_REF,
  sendsHttpRequest,
} from "../capabilities.ts";
import { isStatusEvent } from "../handed-over.ts";
import { primType, refType } from "../stdlib-types.ts";
import { type UnkeyedPart, unkeyedPart } from "../unkeyed-part.ts";
import { checkAnswerType } from "./answer-type.ts";
import { type Ctx, type KumikiError, pureScope, type SymbolTable } from "./context.ts";
import { checkExpr, readApart } from "./expr.ts";
import { inferType } from "./infer.ts";
import {
  checkDeclaredRequest,
  checkRequestFields,
  checkStorageInput,
  checkStorageRequest,
  declareRequestFolds,
} from "./request-fields.ts";
import { noteSentInput, noteSentRequest } from "./sent-body.ts";
import { resolveType } from "./types.ts";
import { noteTypedRead } from "./unhandled-read.ts";

/** Whether `name` is an effect a program can name: one it declares, or a standard one. */
export function isEffect(name: string, sym: SymbolTable): boolean {
  return sym.effects.has(name) || BUILTIN_EFFECTS.has(name);
}

function builtinPayloadType(effect: string, outcome: "ok" | "err"): TypeExpr | null {
  const builtin = BUILTIN_EFFECTS.get(effect);
  return (outcome === "ok" ? builtin?.okType : builtin?.errType) ?? null;
}

/** The input of a standard effect as a bind reads it: a field that names a reducer holds its name. */
function builtinInputRead(effect: string): TypeExpr | null {
  const inType = BUILTIN_EFFECTS.get(effect)?.inType;
  if (inType?.kind !== "TypeRecord") return inType ?? null;
  const fields = inType.fields.map((f) =>
    f.type === REDUCER_REF ? { ...f, type: primType("Text") } : f,
  );
  return { ...inType, fields };
}

export function effectPayloadType(
  effect: string,
  outcome: "ok" | "err",
  sym: SymbolTable,
): TypeExpr | null {
  const eff = sym.effects.get(effect);
  if (!eff) return builtinPayloadType(effect, outcome);
  const out = eff.outType;
  if (!out) return null;
  const u = unaliasType(out, sym);
  const result = u?.kind === "TypeApp" && u.name === "Result" ? u : null;
  if (outcome === "err") {
    if (failsWithMessage(eff.cap)) return MESSAGE_FAILURE;
    if (sendsHttpRequest(eff.cap))
      return failsWithHttpError(out, sym) ? (result?.args[1] ?? null) : null;
    if (result?.args.length !== 2 || !failsWithText(eff.cap)) return null;
    return { kind: "TypePrim", name: "Text", pos: eff.pos };
  }
  if (result) return result.args.length === 2 ? (result.args[0] ?? null) : null;
  return out;
}

/**
 * The type of each bind of an effect's outcome trigger, in order: what the effect answered, and the
 * input it was emitted with. `null` for one the checker leaves untyped: an `.err` off a capability
 * whose failures have no one type, and any bind of a name that is no effect.
 */
export function effectBindTypes(
  { effect, outcome }: { effect: string; outcome: "ok" | "err" },
  sym: SymbolTable,
): [answer: TypeExpr | null, input: TypeExpr | null] {
  const input = sym.effects.get(effect)?.inType ?? builtinInputRead(effect);
  return [effectPayloadType(effect, outcome, sym), input];
}

/** The type of each value `on` hands over by position, in order. */
export function handedOverTypes(on: EventPattern, sym: SymbolTable): (TypeExpr | null)[] {
  if (on.kind === "EffectEvent") return effectBindTypes(on, sym);
  return isStatusEvent(on) ? [refType("HttpError"), primType("Text")] : [];
}

/** The type a stand-in for an effect's outcome is held to; `null` for one the checker leaves open. */
export function effectOutcomeType(
  effect: string,
  outcome: "ok" | "err",
  sym: SymbolTable,
): TypeExpr | null {
  const eff = sym.effects.get(effect);
  if (!eff) return builtinPayloadType(effect, outcome);
  if (outcome === "ok") return effectPayloadType(effect, "ok", sym);
  const out = unaliasType(eff.outType, sym);
  return out?.kind === "TypeApp" && out.name === "Result" && out.args.length === 2
    ? (out.args[1] ?? null)
    : null;
}

/**
 * What the capability of `eff` is asked with: the request its `map-request` builds, or its input.
 * `null` for a request the checker leaves untyped.
 */
export function effectRequestType(eff: EffectDef, sym: SymbolTable): TypeExpr | null {
  if (!eff.mapRequest) return eff.inType;
  return inferType(eff.mapRequest, sym, effectScope(eff, sym, eff.mapRequest));
}

export function checkEffect(eff: EffectDef, sym: SymbolTable, errors: KumikiError[]): void {
  // The runtime registers each standard effect at mount, over whatever codegen wrote under its
  // name, so a declaration under one never runs.
  if (BUILTIN_EFFECTS.has(eff.name)) {
    errors.push({
      code: "E0234",
      kind: "reserved-effect-name",
      message: `Effect "${eff.name}" collides with the built-in effect ${eff.name}; emits of it never run this effect`,
      pos: eff.pos,
    });
  }
  resolveType(eff.inType, sym, errors);
  const unresolved = errors.length;
  resolveType(eff.outType, sym, errors);
  if (errors.length === unresolved) {
    checkHttpFailure(eff, sym, errors);
    checkAnswerType(eff, sym, errors, eff.mapRequest && effectScope(eff, sym, eff.mapRequest));
  }
  if (eff.cap === "http.cancel") {
    const inOk = eff.inType.kind === "TypePrim" && eff.inType.name === "EffectId";
    const outOk = eff.outType.kind === "TypePrim" && eff.outType.name === "Unit";
    if (!inOk || !outOk) {
      errors.push({
        code: "E0303",
        kind: "invalid-cancel-target",
        message: `effect "${eff.name}" with cap=http.cancel must declare in=EffectId out=Unit`,
        pos: eff.pos,
      });
    }
    if (eff.policy) {
      errors.push({
        code: "E0303",
        kind: "invalid-cancel-target",
        message: `effect "${eff.name}" with cap=http.cancel cannot declare a policy`,
        pos: eff.pos,
      });
    }
    if (eff.retry) {
      errors.push({
        code: "E0303",
        kind: "invalid-cancel-target",
        message: `effect "${eff.name}" with cap=http.cancel cannot declare retry`,
        pos: eff.pos,
      });
    }
    if (eff.mapRequest) {
      errors.push({
        code: "E0303",
        kind: "invalid-cancel-target",
        message: `effect "${eff.name}" with cap=http.cancel cannot declare map-request`,
        pos: eff.pos,
      });
    }
  }
  checkTextFailure(eff, sym, errors);
  checkMessageFailure(eff, sym, errors);
  checkDeclaredRequest(eff, sym, errors);
  if (eff.mapRequest) {
    const scope = effectScope(eff, sym, eff.mapRequest);
    declareRequestFolds(eff.mapRequest, eff, sym, scope);
    readApart(eff.mapRequest, sym);
    checkExpr(eff.mapRequest, sym, errors, scope);
    checkRequestFields(eff.mapRequest, eff, sym, errors, scope);
    checkStorageRequest(eff.mapRequest, eff, sym, errors, scope);
    noteSentRequest(eff.mapRequest, eff, sym, scope, errors);
    noteTypedRead(eff.mapRequest, eff, sym, scope);
  } else {
    checkStorageInput(eff, sym, errors);
    noteSentInput(eff, sym);
  }
  // The key runs at dispatch time, so a name unchecked here fails on the first
  // dispatch rather than at check time.
  const key = policyKey(eff.policy);
  if (key) {
    const scope = effectScope(eff, sym, key);
    checkExpr(key, sym, errors, scope);
    checkPolicyKeyType(eff, inferType(key, sym, scope), key.pos, sym, errors);
  } else if (eff.policy?.kind === "PolShare") {
    checkPolicyKeyType(eff, eff.inType, eff.policy.pos, sym, errors);
  }
}

/** Why a key that is `part`, or holds it, is not keyed by its value. */
function unkeyedReason({ part, whole }: UnkeyedPart): string {
  const subject = `${whole ? "it is" : "it holds"} a ${part}`;
  switch (part) {
    case "Float":
      return whole
        ? `${subject}, and NaN is one key though NaN == NaN is false`
        : `${subject}, and inside it NaN, Infinity and -Infinity are one key`;
    case "File":
      return `${subject}, and two Files with the same name, size and type are one key, while == holds only of a File and itself`;

    case "Decoder":
      return `${subject}, and a key keeps none of the check a Decoder.Json(T) runs`;
  }
}

// The dispatcher takes two emits of one key for one request, so a key that is one for two values
// `==` calls different has it abort, or not send, a request it has no reason to.
function checkPolicyKeyType(
  { policy }: EffectDef,
  type: TypeExpr | null,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const unkeyed = unkeyedPart(type, sym);
  if (!type || !unkeyed) return;
  errors.push({
    code: "E0233",
    kind: "policy-key-type",
    message: `A ${policy?.kind === "PolShare" ? "share" : "latest-per-key"} key of type ${typeToString(type)} is not keyed by its value: ${unkeyedReason(unkeyed)}`,
    pos,
  });
}

/** `$1` is the effect's input, and an effect declared `in=Unit` is emitted with none. */
function effectScope(eff: EffectDef, sym: SymbolTable, expr: Expr): Ctx {
  if (declaresNoInput(eff.inType, sym))
    return { ...pureScope("request", [], expr), noInputEffect: eff.name };
  return pureScope("request", [{ name: "$1", type: eff.inType }], expr);
}

// Every request fails with an `HttpError`, and `app.http` routes the failures of an effect only
// when its `out=` says so.
function checkHttpFailure(eff: EffectDef, sym: SymbolTable, errors: KumikiError[]): void {
  if (!sendsHttpRequest(eff.cap) || failsWithHttpError(eff.outType, sym)) return;
  const out = unaliasType(eff.outType, sym);
  const result = out?.kind === "TypeApp" && out.name === "Result" ? out : null;
  if (result && result.args.length !== 2) return;
  const [ok, declared] = result?.args ?? [eff.outType];
  const claim = declared
    ? `declares its error as ${typeToString(declared)}`
    : `declares out=${typeToString(eff.outType)}, which is no Result`;
  errors.push({
    code: "E0307",
    kind: "err-type-not-http-error",
    message: `effect "${eff.name}" with cap=${eff.cap} ${claim}, but ${eff.cap} fails with an HttpError — declare out=Result(${ok ? typeToString(ok) : "Unit"}, HttpError)`,
    pos: eff.pos,
  });
}

/** The two sides of an `out=` that is a `Result`, or `undefined` where it declares no failure. */
function declaredResult(
  eff: EffectDef,
  sym: SymbolTable,
): { ok: TypeExpr; err: TypeExpr } | undefined {
  const out = unaliasType(eff.outType, sym);
  if (out?.kind !== "TypeApp" || out.name !== "Result") return undefined;
  const [ok, err, ...more] = out.args;
  return ok && err && more.length === 0 ? { ok, err } : undefined;
}

function checkMessageFailure(eff: EffectDef, sym: SymbolTable, errors: KumikiError[]): void {
  const declared = failsWithMessage(eff.cap) ? declaredResult(eff, sym) : undefined;
  if (!declared || assignable(MESSAGE_FAILURE, declared.err, sym)) return;
  const takes = typeToString(MESSAGE_FAILURE);
  errors.push({
    code: "E0311",
    kind: "err-type-not-message",
    message: `effect "${eff.name}" with cap=${eff.cap} declares its error as ${typeToString(declared.err)}, but ${eff.cap} delivers a failure as ${takes} — declare out=Result(${typeToString(declared.ok)}, ${takes})`,
    pos: eff.pos,
  });
}

function checkTextFailure(eff: EffectDef, sym: SymbolTable, errors: KumikiError[]): void {
  const result = failsWithText(eff.cap) ? declaredResult(eff, sym) : undefined;
  if (!result) return;
  const { ok, err: declared } = result;
  const e = unaliasType(declared, sym);
  if (e?.kind === "TypePrim" && e.name === "Text") return;
  errors.push({
    code: "E0306",
    kind: "err-type-not-text",
    message: `effect "${eff.name}" with cap=${eff.cap} declares its error as ${typeToString(declared)}, but ${eff.cap} delivers a failure as its message, a Text — declare out=Result(${typeToString(ok)}, Text)`,
    pos: eff.pos,
  });
}
