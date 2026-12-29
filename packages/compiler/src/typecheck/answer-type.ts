import { assignable, typeToString, unaliasType, unknownType } from "../assignable.ts";
import type { EffectDef, Expr, Pos, TypeExpr } from "../ast.ts";
import { decodedType } from "../builtin-calls.ts";
import {
  failsWithMessage,
  failsWithText,
  MESSAGE_FAILURE,
  onlyHostAnswers,
  requestSchema,
  sendsHttpRequest,
} from "../capabilities.ts";
import { undecodableErrors } from "../held-decoder.ts";
import { appType, primType, recordType, refType } from "../stdlib-types.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { forEachLiteral, type Named, writtenCalls } from "./request-fields.ts";
import { resolveType } from "./types.ts";

/** What a built-in handler gives `.ok`, built around the type a request's `decode` delivers. */
type Answer = { readonly around: (decoded: TypeExpr) => TypeExpr; readonly is: string };

const RESPONSE: Answer = { around: (decoded) => decoded, is: "the response it decodes" };
const READ: Answer = {
  around: (decoded) => appType("Option", decoded),
  is: "an Option, None when nothing is stored under the key",
};
const QUERY: Answer = {
  around: (record) => appType("List", record),
  is: "a List of the records it reads",
};
const WRITE: Answer = { around: () => primType("Unit"), is: "Unit" };
const POSITION: Answer = {
  around: () => {
    const float = primType("Float");
    return recordType({ latitude: float, longitude: float, accuracy: float });
  },
  is: "a position",
};

/**
 * What the built-in handler of `cap` answers a request with the fields `names`; `undefined` where a
 * host provider answers.
 */
function answerOf(cap: string, names: readonly string[]): Answer | undefined {
  if (sendsHttpRequest(cap)) return RESPONSE;
  if (onlyHostAnswers(cap) || cap === "http.cancel") return undefined;
  if (cap === "geo.read") return POSITION;
  if (!cap.endsWith(".read")) return WRITE;
  return cap === "indexed.read" && !names.includes("key") ? QUERY : READ;
}

const namesOf = (named: readonly Named[]): string[] => named.map((n) => n.name);

/** A request `eff` is known to make: the fields it names, and what its `decode` delivers. */
type Shape = { readonly names: readonly string[]; readonly decoded?: TypeExpr | undefined };

/**
 * The requests `eff` is known to make: its input, or each literal its `map-request` writes. Only
 * `indexed.read` answers by what a request names, so one that may name a `key` this cannot see is
 * none of its answers, and any other capability answers one it knows nothing of.
 */
function requestShapes(eff: EffectDef, sym: SymbolTable, scope: Ctx | undefined): Shape[] {
  const byKey = eff.cap === "indexed.read";
  const shapes: Shape[] = [];
  if (eff.mapRequest && scope) {
    forEachLiteral(eff.mapRequest, sym, scope, (named, _ctx, whole) => {
      const names = namesOf(named);
      if (byKey && !whole && !names.includes("key")) return;
      shapes.push({ names, decoded: deliveries(eff.cap, named, sym)[0]?.decoded });
    });
  } else {
    const input = unaliasType(eff.inType, sym);
    if (input?.kind === "TypeRecord") shapes.push({ names: input.fields.map((f) => f.name) });
  }
  return byKey || shapes.length > 0 ? shapes : [{ names: [] }];
}

/** What `out=` gives `.ok`; `undefined` for a `Result` that does not say. */
function declaredOk(eff: EffectDef, sym: SymbolTable): TypeExpr | undefined {
  const out = unaliasType(eff.outType, sym);
  if (out?.kind !== "TypeApp" || out.name !== "Result") return eff.outType;
  return out.args.length === 2 ? out.args[0] : undefined;
}

/** Whether `t` is reported for what it is, so that no other type is held to it. */
function refusedAsWritten(t: TypeExpr, sym: SymbolTable): boolean {
  const errors = undecodableErrors(t, sym);
  // This look reports nothing, so a refinement it judges is left for the real check to report.
  resolveType(t, { ...sym, appliedIntArgs: new WeakSet() }, errors);
  return errors.length > 0;
}

/** What an effect on the capability of `eff` fails with, or what `eff` says where any failure is taken. */
function errOf(eff: EffectDef, sym: SymbolTable): TypeExpr {
  if (sendsHttpRequest(eff.cap)) return refType("HttpError");
  if (failsWithText(eff.cap)) return primType("Text");
  const out = unaliasType(eff.outType, sym);
  const declared = out?.kind === "TypeApp" && out.name === "Result" ? out.args[1] : undefined;
  return (failsWithMessage(eff.cap) ? undefined : declared) ?? MESSAGE_FAILURE;
}

function refuse(
  eff: EffectDef,
  ok: TypeExpr,
  answers: string,
  takes: TypeExpr,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  errors.push({
    code: "E0310",
    kind: "wrong-answer-type",
    message: `effect "${eff.name}" declares its answer as ${typeToString(ok)}, but ${answers} — declare out=${typeToString(appType("Result", takes, errOf(eff, sym)))}`,
    pos,
  });
}

type Refused = { readonly answer: Answer; readonly decoded?: TypeExpr | undefined };

/**
 * The answer `eff` is known to give that its `out=` cannot take, whatever the request decodes by,
 * and what the request does decode by where that is written.
 */
function refusedAnswer(
  eff: EffectDef,
  ok: TypeExpr,
  sym: SymbolTable,
  scope: Ctx | undefined,
): Refused | undefined {
  const refused = requestShapes(eff, sym, scope).flatMap(({ names, decoded }): Refused[] => {
    const answer = answerOf(eff.cap, names);
    if (!answer || assignable(answer.around(unknownType(eff.pos)), ok, sym)) return [];
    return [{ answer, decoded }];
  });
  return refused.find((r) => r.decoded) ?? refused[0];
}

/**
 * An effect's `out=`, held to what the built-in handler of its capability answers. A handle no
 * stored or sent data can be is refused in it, as `Decoder.Json` refuses one.
 */
export function checkAnswerType(
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
  scope: Ctx | undefined,
): void {
  const ok = declaredOk(eff, sym);
  if (!ok || !answerOf(eff.cap, [])) return;
  errors.push(...undecodableErrors(ok, sym));
  if (refusedAsWritten(ok, sym)) return;
  const refused = refusedAnswer(eff, ok, sym, scope);
  if (refused) {
    // An `out=` written for a read by key names the record inside its `Option`.
    const record = ok.kind === "TypeApp" && ok.name === "Option" ? ok.args[0] : undefined;
    const { answer, decoded } = refused;
    const takes = answer.around(decoded ?? ((answer === QUERY && record) || ok));
    refuse(eff, ok, `${eff.cap} answers ${answer.is}`, takes, eff.outType.pos, sym, errors);
  } else if (eff.mapRequest && scope) checkDecodes(eff.mapRequest, eff, ok, sym, errors, scope);
}

/** The decoders an `emit`'s argument writes for an effect with no `map-request`, held to its `out=`. */
export function checkEmittedDecodes(
  arg: Expr,
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const ok = declaredOk(eff, sym);
  // What the declaration is refused for is not reported again at each emit.
  if (!ok || refusedAsWritten(ok, sym) || refusedAnswer(eff, ok, sym, undefined)) return;
  checkDecodes(arg, eff, ok, sym, errors, ctx);
}

/** Each decoder written in a literal `request`, held to what `out=` gives `.ok`. */
function checkDecodes(
  request: Expr,
  eff: EffectDef,
  ok: TypeExpr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  forEachLiteral(request, sym, ctx, (named) => {
    const answer = answerOf(eff.cap, namesOf(named));
    if (!answer) return;
    for (const { call, decoded } of deliveries(eff.cap, named, sym)) {
      const takes = answer.around(decoded);
      if (assignable(takes, ok, sym)) continue;
      const answers = `${eff.cap} with ${call.callee} answers ${typeToString(takes)}`;
      refuse(eff, ok, answers, takes, call.pos, sym, errors);
    }
  });
}

type Delivery = { readonly call: Expr & { kind: "Call" }; readonly decoded: TypeExpr };

/** Each decoder a literal request on `cap` writes, with the type it delivers where it says one. */
function deliveries(cap: string, named: readonly Named[], sym: SymbolTable): Delivery[] {
  const decode = named.find((n) => n.name === "decode");
  const field = requestSchema(cap, namesOf(named))?.fields.find((f) => f.name === "decode");
  if (!decode || !field) return [];
  return writtenCalls(decode.value).flatMap((call) => {
    const decoded = field.refused?.calls.includes(call.callee) ? undefined : deliveredBy(call);
    return decoded && !refusedAsWritten(decoded, sym) ? [{ call, decoded }] : [];
  });
}

const DELIVERED: ReadonlyMap<string, TypeExpr> = new Map([
  ["Decoder.Text", primType("Text")],
  ["Decoder.Bytes", primType("Bytes")],
  ["Decoder.None", primType("Unit")],
]);

/** The type a call of a `Decoder` delivers. */
function deliveredBy(call: Expr & { kind: "Call" }): TypeExpr | undefined {
  return call.callee === "Decoder.Json" ? decodedType(call.args[0]) : DELIVERED.get(call.callee);
}
