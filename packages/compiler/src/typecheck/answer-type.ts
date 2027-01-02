import { declaredAnswer, isStream } from "../answers.ts";
import { assignable, typeToString, unaliasType, unknownType } from "../assignable.ts";
import type { EffectDef, Expr, Pos, TypeExpr } from "../ast.ts";
import { decodedType } from "../builtin-calls.ts";
import {
  answersIn,
  failsWithText,
  MESSAGE_FAILURE,
  messageFailure,
  onlyHostAnswers,
  requestSchema,
  sendsHttpRequest,
} from "../capabilities.ts";
import { holdsBytes, undecodableErrors } from "../held-decoder.ts";
import { appType, primType, recordType, refType } from "../stdlib-types.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { inferType } from "./infer.ts";
import {
  forEachEnd,
  forEachLiteral,
  type Named,
  namedFields,
  writtenCalls,
} from "./request-fields.ts";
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
const MESSAGE: Answer = { around: (decoded) => decoded, is: "the message it decodes" };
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
  if (cap === "socket.connect") return MESSAGE;
  if (cap === "storage.watch") return READ;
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
      shapes.push({ names, decoded: deliveries(eff, named, sym)[0]?.decoded });
    });
  } else {
    const input = unaliasType(eff.inType, sym);
    if (input?.kind === "TypeRecord") shapes.push({ names: input.fields.map((f) => f.name) });
  }
  return byKey || shapes.length > 0 ? shapes : [{ names: [] }];
}

/** What `out=` gives `.ok`, or `.item` of a stream; `undefined` where it does not say. */
const declaredGift = (eff: EffectDef, sym: SymbolTable): TypeExpr | undefined =>
  declaredAnswer(eff.outType, sym)?.gives;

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
  const declared = declaredAnswer(eff.outType, sym)?.fails;
  return messageFailure(eff.cap) ?? declared ?? MESSAGE_FAILURE;
}

/** The `out=` of an effect as `eff`, for one that gives `gives`. */
function outGiving(gives: TypeExpr, streams: boolean, eff: EffectDef, sym: SymbolTable): string {
  const out = appType(streams ? "Stream" : "Result", gives, errOf(eff, sym));
  return `out=${typeToString(out)}`;
}

/** E0310 where `out=` is a stream and the capability of `eff` answers once, or the other way round. */
export function refusesAnswerForm(
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
): boolean {
  const answer = declaredAnswer(eff.outType, sym);
  const answers = answersIn(eff.cap);
  const streams = answers === "items";
  if (!answer || answers === undefined || answer.streams === streams) return false;
  errors.push({
    code: "E0310",
    kind: "wrong-answer-type",
    message:
      `effect "${eff.name}" declares out=${typeToString(eff.outType)}, but ${eff.cap} answers ` +
      `${streams ? "many times, and ends with one result" : "once"} — declare ` +
      outGiving(answer.gives, streams, eff, sym),
    pos: eff.outType.pos,
  });
  return true;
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
    message: `effect "${eff.name}" declares its answer as ${typeToString(ok)}, but ${answers} — declare ${outGiving(takes, isStream(eff, sym), eff, sym)}`,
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
  const ok = declaredGift(eff, sym);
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
    return;
  }
  if (eff.mapRequest && scope) checkDecodes(eff.mapRequest, eff, ok, sym, errors, scope);
  checkAnswerIsRead(eff, ok, sym, errors, scope);
}

/**
 * Warns (W0236) of each request an effect makes to a server with no `decode`, since its answer is then
 * taken for what `out=` declares, whatever the server sent.
 */
function checkAnswerIsRead(
  eff: EffectDef,
  ok: TypeExpr,
  sym: SymbolTable,
  errors: KumikiError[],
  scope: Ctx | undefined,
): void {
  const answer = unaliasType(ok, sym);
  const asksServer = sendsHttpRequest(eff.cap) || eff.cap === "socket.connect";
  if (!asksServer || (answer?.kind === "TypePrim" && answer.name === "Unit")) return;
  const { decoder, named = true } = decoderOf(ok, sym);
  const warn = (wayOut: string, pos: Pos, isWritten = false) =>
    errors.push({
      code: "W0236",
      kind: "unchecked-answer",
      severity: "warning",
      message:
        `Effect "${eff.name}" sends a request with no decode, so ` +
        `.${isStream(eff, sym) ? "item" : "ok"} is handed whatever the ` +
        `server sends as ${typeToString(ok)}: ${decoder === undefined ? NO_DECODER : wayOut}` +
        `${named ? "" : ", T being a type declared for that"}`,
      pos,
      ...(decoder !== undefined && named && isWritten ? { decoder } : {}),
    });
  if (!eff.mapRequest || !scope) {
    if (!lacksDecode(eff.inType, sym)) return;
    warn(`declare decode: Decoder in its in=, and emit it with ${decoder}`, eff.inType.pos);
    return;
  }
  forEachEnd(eff.mapRequest, sym, scope, (request, at) => {
    const written = namedFields(request);
    const lacks = written
      ? written.whole && !namesOf(written.named).includes("decode")
      : lacksDecode(inferType(request, sym, at), sym);
    if (lacks) warn(`add decode: ${decoder} to the request`, request.pos, written !== undefined);
  });
}

/** Whether a request of type `t` is known to be a record with no `decode`. */
function lacksDecode(t: TypeExpr | null, sym: SymbolTable): boolean {
  const request = t && unaliasType(t, sym);
  return request?.kind === "TypeRecord" && request.fields.every((f) => f.name !== "decode");
}

const NO_DECODER =
  "no decoder reads a Bytes inside an answer's JSON, so declare in out= what that JSON holds";

/**
 * The decoder that reads an answer as `ok`, or none where no JSON holds one; `named` is false where
 * its `T` stands for a type the program has yet to declare.
 */
function decoderOf(ok: TypeExpr, sym: SymbolTable): { decoder?: string; named?: boolean } {
  const around =
    ok.kind === "TypeApp" ? AROUND_A_BODY.find(([, type]) => type === ok.name) : undefined;
  if (around && ok.kind === "TypeApp" && ok.args[0]) {
    const { decoder, ...rest } = decoderOf(ok.args[0], sym);
    return decoder === undefined ? rest : { ...rest, decoder: `${around[0]}(${decoder})` };
  }
  const bytes = DELIVERED.get("Decoder.Bytes");
  if (bytes && assignable(bytes, ok, sym)) return { decoder: "Decoder.Bytes" };
  if (holdsBytes(ok, sym)) return {};
  return spelledInDecoder(ok)
    ? { decoder: `Decoder.Json(${typeToString(ok)})` }
    : { decoder: "Decoder.Json(T)", named: false };
}

/** Whether `Decoder.Json` takes `t` as it is written in a declaration: a union has to have a name. */
function spelledInDecoder(t: TypeExpr): boolean {
  switch (t.kind) {
    case "TypePrim":
    case "TypeRef":
      return true;
    case "TypeApp":
      return t.args.every(spelledInDecoder);
    case "TypeRecord":
      return t.fields.every((f) => f.default === undefined && spelledInDecoder(f.type));
    default:
      return false;
  }
}

/** The decoders an `emit`'s argument writes for an effect with no `map-request`, held to its `out=`. */
export function checkEmittedDecodes(
  arg: Expr,
  eff: EffectDef,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const ok = declaredGift(eff, sym);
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
    for (const { call, decoded } of deliveries(eff, named, sym)) {
      const takes = answer.around(decoded);
      if (assignable(takes, ok, sym)) continue;
      const answers = `${eff.cap} with ${call.callee} answers ${typeToString(takes)}`;
      refuse(eff, ok, answers, takes, call.pos, sym, errors);
    }
  });
}

type Delivery = { readonly call: Expr & { kind: "Call" }; readonly decoded: TypeExpr };

/** Each decoder a literal request of `eff` writes, with the type it delivers where it says one. */
function deliveries(eff: EffectDef, named: readonly Named[], sym: SymbolTable): Delivery[] {
  const decode = named.find((n) => n.name === "decode");
  const schema = requestSchema(eff.cap, namesOf(named), isStream(eff, sym));
  const field = schema?.fields.find((f) => f.name === "decode");
  if (!decode || !field) return [];
  return writtenCalls(decode.value).flatMap((call) => {
    if (field.refused?.calls.includes(call.callee)) return [];
    return deliveredBy(call)
      .filter((decoded) => !refusedAsWritten(decoded, sym))
      .map((decoded) => ({ call, decoded }));
  });
}

const DELIVERED: ReadonlyMap<string, TypeExpr> = new Map([
  ["Decoder.Text", primType("Text")],
  ["Decoder.Bytes", primType("Bytes")],
  ["Decoder.None", primType("Unit")],
]);

/** Each decoder that reads what comes around a body, and the type that holds both. */
const AROUND_A_BODY: readonly (readonly [decoder: string, type: string])[] = [
  ["Decoder.Response", "HttpResponse"],
  ["Decoder.Event", "ServerEvent"],
];

/** The types a call of a `Decoder` may deliver: one, but for a call whose argument branches. */
function deliveredBy(call: Expr & { kind: "Call" }): TypeExpr[] {
  const [arg] = call.args;
  const around = AROUND_A_BODY.find(([decoder]) => decoder === call.callee);
  if (around) {
    const read = arg
      ? writtenCalls(arg).filter((c) => !AROUND_A_BODY.some(([d]) => d === c.callee))
      : [];
    return read.flatMap(deliveredBy).map((body) => appType(around[1], body));
  }
  const delivered = call.callee === "Decoder.Json" ? decodedType(arg) : DELIVERED.get(call.callee);
  return delivered ? [delivered] : [];
}
