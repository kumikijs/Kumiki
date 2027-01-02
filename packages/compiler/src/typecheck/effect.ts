import type { EffectOutcome } from "@kumikijs/runtime";
import { type DeclaredAnswer, declaredAnswer } from "../answers.ts";
import { assignable, isOpaque, typeToString, unaliasType } from "../assignable.ts";
import type { EffectDef, Expr, Pos, ReducerDef, TypeExpr } from "../ast.ts";
import { policyKey } from "../ast.ts";
import {
  BUILTIN_EFFECTS,
  declaresNoInput,
  failsWithHttpError,
  failsWithText,
  messageFailure,
  REDUCER_REF,
  sendsHttpRequest,
} from "../capabilities.ts";
import { ANSWER_EVENT, isAnswerEvent, isStatusEvent } from "../handed-over.ts";
import { appType, KEYED_TEXTS, primType, ROUTE_TYPE, refType } from "../stdlib-types.ts";
import type { EventEffect } from "../test-sections.ts";
import { type UnkeyedPart, unkeyedPart } from "../unkeyed-part.ts";
import { checkAnswerType, refusesAnswerForm } from "./answer-type.ts";
import { askedType } from "./confirm-answers.ts";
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
import { resolveAnswerType, resolveType } from "./types.ts";
import { noteTypedRead } from "./unhandled-read.ts";

/** Whether `name` is an effect a program can name: one it declares, or a standard one. */
export function isEffect(name: string, sym: SymbolTable): boolean {
  return sym.effects.has(name) || BUILTIN_EFFECTS.has(name);
}

/**
 * Why `effect` has no such outcome to run a reducer on: it is neither declared nor standard, or its
 * result is another, as no effect but a stream has an `item`.
 */
export function effectOutcomeError(effect: EventEffect, sym: SymbolTable): KumikiError | undefined {
  const { name, outcome, pos } = effect;
  if (!isEffect(name, sym)) {
    return {
      code: "E0104",
      kind: "undef-effect",
      message: `Reference to undefined effect "${name}"`,
      pos,
    };
  }
  if (outcome === "ok" || outcome === "err") return undefined;
  if (`${name}.${outcome}` === ANSWER_EVENT) return undefined;
  const eff = sym.effects.get(name);
  const answer = declaredAnswer(eff?.outType ?? null, sym);
  // An `out=` that does not resolve is reported there.
  const resolves = eff === undefined || (answer !== undefined && !isOpaque(eff.outType, sym));
  if (outcome === "item" && (answer?.streams || !resolves)) return undefined;
  const message =
    outcome === "item"
      ? `Effect "${name}" has no items: it answers once, through ${name}.ok or ${name}.err. An ` +
        "effect that answers many times declares out=Stream(T, E)"
      : `Effect "${name}" has no outcome "${outcome}": its result is ` +
        `${answer?.streams ? `${name}.item, ` : ""}${name}.ok or ${name}.err`;
  return { code: "E0108", kind: "undef-member", message, pos };
}

function builtinPayloadType(effect: string, outcome: EffectOutcome): TypeExpr | null {
  const builtin = BUILTIN_EFFECTS.get(effect);
  if (builtin === undefined || outcome === "item") return null;
  return outcome === "ok" ? builtin.okType : builtin.errType;
}

/** What `.ok` is handed: what the effect answers, and nothing at the end of a stream. */
const okTypeOf = (answer: DeclaredAnswer): TypeExpr =>
  answer.streams ? primType("Unit") : answer.gives;

const ROUTE_QUERY_FIELDS = ROUTE_TYPE.fields.filter(
  ({ name }) => name === "query" || name === "query-all",
);

/**
 * The input of a standard effect as a bind reads it: a field that names a reducer holds its name,
 * and a query, in which a key takes one value or several, is the two fields a `Route` has for its own.
 */
function builtinInputRead(effect: string): TypeExpr | null {
  const inType = BUILTIN_EFFECTS.get(effect)?.inType;
  if (inType?.kind !== "TypeRecord") return inType ?? null;
  const fields = inType.fields.flatMap((f) => {
    if (f.type === REDUCER_REF) return [{ ...f, type: primType("Text") }];
    return f.type === KEYED_TEXTS ? ROUTE_QUERY_FIELDS : [f];
  });
  return { ...inType, fields };
}

export function effectPayloadType(
  effect: string,
  outcome: EffectOutcome,
  sym: SymbolTable,
): TypeExpr | null {
  const eff = sym.effects.get(effect);
  if (!eff) return builtinPayloadType(effect, outcome);
  const answer = declaredAnswer(eff.outType, sym);
  if (outcome === "err") {
    const failure = messageFailure(eff.cap);
    if (failure) return failure;
    if (sendsHttpRequest(eff.cap))
      return failsWithHttpError(eff.outType, sym) ? (answer?.fails ?? null) : null;
    if (!answer?.fails || !failsWithText(eff.cap)) return null;
    return { kind: "TypePrim", name: "Text", pos: eff.pos };
  }
  return effectOutcomeType(effect, outcome, sym);
}

/**
 * The type of each bind of an effect's outcome trigger, in order: what the effect answered, and the
 * input it was emitted with. `null` for one the checker leaves untyped: an `.err` off a capability
 * whose failures have no one type, and any bind of a name that is no effect.
 */
export function effectBindTypes(
  { effect, outcome }: { effect: string; outcome: EffectOutcome },
  sym: SymbolTable,
): [answer: TypeExpr | null, input: TypeExpr | null] {
  const input = sym.effects.get(effect)?.inType ?? builtinInputRead(effect);
  return [effectPayloadType(effect, outcome, sym), input];
}

/** The type of each value the trigger of `r` hands over by position, in order. */
export function handedOverTypes(
  { name, on }: Pick<ReducerDef, "name" | "on">,
  sym: SymbolTable,
): (TypeExpr | null)[] {
  if (on.kind === "EffectEvent") return effectBindTypes(on, sym);
  if (isAnswerEvent(on)) return [askedType(name, sym)];
  return isStatusEvent(on) ? [refType("HttpError"), primType("Text")] : [];
}

/** The type a stand-in for an effect's outcome is held to; `null` for one the checker leaves open. */
export function effectOutcomeType(
  effect: string,
  outcome: EffectOutcome,
  sym: SymbolTable,
): TypeExpr | null {
  const eff = sym.effects.get(effect);
  if (!eff) return builtinPayloadType(effect, outcome);
  const answer = declaredAnswer(eff.outType, sym);
  if (!answer) return null;
  if (outcome === "err") return answer.fails ?? null;
  if (outcome === "ok") return okTypeOf(answer);
  return answer.streams ? answer.gives : null;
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
  resolveAnswerType(eff.outType, sym, errors);
  const misformed = errors.length === unresolved && refusesAnswerForm(eff, sym, errors);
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
  if (!misformed) {
    checkTextFailure(eff, sym, errors);
    checkMessageFailure(eff, sym, errors);
  }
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
  const answer = declaredAnswer(eff.outType, sym);
  if (!answer) return;
  const claim = answer.fails
    ? `declares its error as ${typeToString(answer.fails)}`
    : `declares out=${typeToString(eff.outType)}, which is no Result`;
  errors.push({
    code: "E0307",
    kind: "err-type-not-http-error",
    message: `effect "${eff.name}" with cap=${eff.cap} ${claim}, but ${eff.cap} fails with an HttpError — declare ${outFailingWith(refType("HttpError"), answer)}`,
    pos: eff.pos,
  });
}

/** The `out=` that answers as `answer` does, and fails with `failure`. */
const outFailingWith = (failure: TypeExpr, { streams, gives }: DeclaredAnswer): string =>
  `out=${typeToString(appType(streams ? "Stream" : "Result", gives, failure))}`;

function checkMessageFailure(eff: EffectDef, sym: SymbolTable, errors: KumikiError[]): void {
  const failure = messageFailure(eff.cap);
  const answer = declaredAnswer(eff.outType, sym);
  if (!failure || !answer?.fails || assignable(failure, answer.fails, sym)) return;
  errors.push({
    code: "E0311",
    kind: "err-type-not-message",
    message: `effect "${eff.name}" with cap=${eff.cap} declares its error as ${typeToString(answer.fails)}, but ${eff.cap} delivers a failure as ${typeToString(failure)} — declare ${outFailingWith(failure, answer)}`,
    pos: eff.pos,
  });
}

function checkTextFailure(eff: EffectDef, sym: SymbolTable, errors: KumikiError[]): void {
  const answer = failsWithText(eff.cap) ? declaredAnswer(eff.outType, sym) : undefined;
  if (!answer?.fails) return;
  const e = unaliasType(answer.fails, sym);
  if (e?.kind === "TypePrim" && e.name === "Text") return;
  errors.push({
    code: "E0306",
    kind: "err-type-not-text",
    message: `effect "${eff.name}" with cap=${eff.cap} declares its error as ${typeToString(answer.fails)}, but ${eff.cap} delivers a failure as its message, a Text — declare ${outFailingWith(primType("Text"), answer)}`,
    pos: eff.pos,
  });
}
