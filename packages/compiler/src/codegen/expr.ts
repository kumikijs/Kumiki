import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import type { Emitted, Expr, FnDef, FragmentShape, KeyKind, Pattern, Pos } from "../ast.ts";
import { policyKey } from "../ast.ts";
import { callsBuiltin, decodedType, qualifiedMember, RUN_REDUCER } from "../builtin-calls.ts";
import { BUILTIN_EFFECTS, fieldNamesReducer } from "../capabilities.ts";
import { runningRead } from "../effect-member.ts";
import { type ParseReading, parseQualifier, qualifierType } from "../parse-reading.ts";
import { placeOf } from "../program-files.ts";
import { fragmentArgument } from "../stdlib-members.ts";
import {
  addBind,
  bindRef,
  childCtx,
  declareBind,
  type EvalCtx,
  fieldKey,
  fnEvalCtx,
  fnVar,
  foldStepVar,
  type GenCtx,
  jsBinding,
  jsProperty,
  makeEvalCtx,
  type PendingWrites,
  propertyKey,
} from "./context.ts";
import { refinementJs } from "./emit-type.ts";
import {
  endsInUpdate,
  ownerOf,
  type Place,
  placeOfAccumulator,
  readsWithin,
  updatesAgain,
  updatesPlace,
} from "./in-place.ts";
import { leftOutJs } from "./left-out.ts";

/** Extract the reducer name from a `run-reducer(name)` argument (a bare ref). */
export function reducerNameArg(e: Expr | undefined): string {
  if (e?.kind === "Ref") return e.name;
  if (e?.kind === "Variant") return e.name;
  return "";
}

function requiredArg(callee: string, args: Expr[], pos: Pos, ctx: EvalCtx): string {
  const arg = args[0];
  if (!arg) {
    throw new Error(
      `${callee}() at ${placeOf(pos)} is missing its argument — run \`check\` for the diagnostic`,
    );
  }
  return jsOfExpr(arg, ctx);
}

/** The lowering of one reading: text in, `Some(value)` or `None` out. */
export function readingJs(reading: ParseReading, a: string): string {
  switch (reading) {
    // The rule lives in the runtime helper; a copy inlined here would be a second definition.
    case "Int":
      return `_s.parseIntOpt(${a})`;
    case "Float":
      return `_s.parseFloatOpt(${a})`;
    case "Time":
      return `_s.parseTime(${a})`;
    case "Bool":
      return `((_v) => _v === "true" ? _s.Some(true) : _v === "false" ? _s.Some(false) : _s.None)(${a})`;
    case "Text":
      return `((_v) => (typeof _v === "string" && _v.length > 0) ? _s.Some(_v) : _s.None)(${a})`;
    case "Bytes":
      return `((_v) => (typeof _v === "string" && _v.length > 0) ? _s.Some(_s.bytesFromText(_v)) : _s.None)(${a})`;
  }
}

function parseJs(callee: string, args: Expr[], pos: Pos, ctx: EvalCtx): string {
  const a = requiredArg(callee, args, pos, ctx);
  const qualifier = callee.slice(0, callee.indexOf("."));
  const answer = parseQualifier(qualifier, ctx.gen);
  if (answer.kind !== "reading") {
    throw new Error(
      `${callee}() at ${placeOf(pos)} names a type no text has a reading as — run \`check\` for the diagnostic`,
    );
  }
  const read = readingJs(answer.reading, a);
  const refine = refinementJs({ kind: "TypeRef", name: qualifier, pos }, ctx.gen);
  if (refine === undefined) return read;
  return `((_o) => (_o.${VARIANT_TAG_FIELD} === "Some" && !(${refine})(_o._0)) ? _s.None : _o)(${read})`;
}

/** `T.from-json(text)`: `text` read as JSON by the check `Decoder.Json(T)` lowers to. */
function fromJsonJs(callee: string, args: Expr[], pos: Pos, ctx: EvalCtx): string {
  const text = requiredArg(callee, args, pos, ctx);
  const type = qualifierType(callee.slice(0, callee.indexOf(".")), pos, ctx.gen);
  ctx.gen.readsJson = true;
  return `readJson(${text}, ${(type && ctx.gen.decoders.decoderOf(type)) ?? `"json"`})`;
}

function fnCallJs(callee: string, args: Expr[], ctx: EvalCtx): string {
  return `${fnVar(callee)}(${args.map((a) => jsOfExpr(a, ctx)).join(", ")})`;
}

/** `record`, a `Route` of `fields`, with the `query-all` its `query` says. */
function withQueryAll(
  record: string,
  fields: (Expr & { kind: "RecordLit" })["fields"],
  ctx: EvalCtx,
): string {
  const query = fields.find((f) => f.name === "query")?.value;
  if (query?.kind === "Wildcard") return `{ ...${record}, "query-all": ${jsOfExpr(query, ctx)} }`;
  return `((r) => ({ ...r, "query-all": ${leftOutJs("query-all", "r.query")} }))(${record})`;
}

/** A fragment as an arrow, its body parenthesized: a record or map literal would read as a block. */
function fragmentArrowJs(params: readonly string[], body: string): string {
  return `((${params.join(", ")}) => (${body}))`;
}

/** `e`'s value, which may go anywhere: a container it reads whole is no longer written in place. */
export function jsOfExpr(e: Expr, ctx: EvalCtx): string {
  const js = lentJs(e, ctx, readJs(e, ctx));
  return e.sentAs ? ctx.gen.encoders.sentJs(js, e.sentAs) : js;
}

/** `e`, whose value goes back to `place`: an update of what is there is made in place. */
export function backToPlaceJs(e: Expr, ctx: EvalCtx, place: Place): string {
  switch (e.kind) {
    case "MatchExpr":
    case "IfExpr":
    case "LetIn":
      return branchesJs(e, ctx, (branch, inner) => backToPlaceJs(branch, inner, place));
    default:
      if (place.isReadBy(e, ctx)) return readJs(e, ctx);
      if (updatesPlace(e, ctx, place) || updatesAgain(e, ctx, place)) {
        return methodCallJs(e.receiver, e.method, e.args, ctx, e.keyKind, e.fragmentShape, place);
      }
      return jsOfExpr(e, ctx);
  }
}

/** `e` where it asks whether an effect is running, or null. */
function runningJs(e: Expr, ctx: EvalCtx): string | null {
  const read = runningRead(e);
  if (read === null) return null;
  const { slots, effects } = ctx.gen;
  const { name } = read;
  if (ctx.localBinds.has(name) || slots.some((s) => s.name === name)) return null;
  if (!effects.some((d) => d.name === name) && !BUILTIN_EFFECTS.has(name)) return null;
  if (ctx.beforeStart) return "false";
  const args = read.args.map((a) => effectArgJs(name, a, ctx));
  return `_s.running(${["App", JSON.stringify(name), ...args].join(", ")})`;
}

/** `e` as it is read, for what goes no further than the expression it is in. */
function readJs(e: Expr, ctx: EvalCtx): string {
  const running = runningJs(e, ctx);
  if (running !== null) return running;
  switch (e.kind) {
    case "Num":
      return String(e.value);
    case "Str":
      return JSON.stringify(e.value);
    case "Bool":
      return e.value ? "true" : "false";
    case "Unit":
      return "null";
    case "Null":
      // Only reached without `check()`; lowered to JavaScript `null` it would pass for `()`.
      throw new Error(
        `\`null\` at ${placeOf(e.pos)} has no lowering — run \`check\` for the diagnostic`,
      );
    case "Ref": {
      if (ctx.localBinds.has(e.name)) return bindRef(ctx, e.name);
      if (e.name === "now") return `_s.now()`;
      // `route` is an auto-managed slot maintained by the runtime.
      if (e.name === "route") ctx.gen.readsRoute = true;
      if (e.name === "route" || ctx.gen.slots.some((s) => s.name === e.name)) {
        return slotReadJs(e.name, ctx.pendingWrites);
      }
      return jsBinding(e.name);
    }
    case "BinOp": {
      const l = jsOfExpr(e.lhs, ctx);
      const r = jsOfExpr(e.rhs, ctx);
      if (e.op === "+") {
        return `_s.add(${shownOperandJs(l, e.lhs, ctx.gen)}, ${shownOperandJs(r, e.rhs, ctx.gen)})`;
      }
      if (e.op === "&") return `(${l} && ${r})`;
      if (e.op === "|") return `(${l} || ${r})`;
      if (e.op === "==") return `_s.eq(${l}, ${r})`;
      if (e.op === "!=") return `(!_s.eq(${l}, ${r}))`;
      return `(${l} ${e.op} ${r})`;
    }
    case "UnaryOp":
      return `(${e.op === "!" ? "!" : "-"}${jsOfExpr(e.rhs, ctx)})`;
    case "FieldAccess": {
      const within = e.accessKind === "field" || readsWithin(e.field);
      const baseJs = (within ? readJs : jsOfExpr)(e.base, ctx);
      if (e.accessKind === "field") return `(${baseJs})[${fieldKey(e.field)}]`;
      const read = MEMBER_READS.get(e.field);
      if (read) return read(baseJs, e, ctx.gen);
      return `(${baseJs})[${fieldKey(e.field)}]`;
    }
    case "Index": {
      return `_s.index(${readJs(e.base, ctx)}, ${jsOfExpr(e.index, ctx)})`;
    }
    case "Call": {
      const cn = e.callee;
      if (!callsBuiltin(cn, (name) => ctx.gen.fns.some((f) => f.name === name))) {
        return fnCallJs(cn, e.args, ctx);
      }
      if (cn === RUN_REDUCER) {
        return `_s.runReducerStep(App, _init, ${JSON.stringify(reducerNameArg(e.args[0]))}, _event)`;
      }
      if (cn === "now") return `_s.now()`;
      const typeMember = qualifiedMember(cn);
      if (typeMember === "fresh") return `_s.freshId()`;
      if (typeMember === "parse") return parseJs(cn, e.args, e.pos, ctx);
      if (typeMember === "from-json") return fromJsonJs(cn, e.args, e.pos, ctx);
      if (typeMember === "show") {
        return showJs(requiredArg(cn, e.args, e.pos, ctx), e.args[0], ctx.gen);
      }
      // Duration constructors → milliseconds (Time is stored as a raw ms number).
      if (cn === "Duration.ms") return `(${requiredArg(cn, e.args, e.pos, ctx)})`;
      if (cn === "Duration.s") return `((${requiredArg(cn, e.args, e.pos, ctx)}) * 1000)`;
      if (cn === "Duration.m" || cn === "Duration.min")
        return `((${requiredArg(cn, e.args, e.pos, ctx)}) * 60000)`;
      if (cn === "Duration.h") return `((${requiredArg(cn, e.args, e.pos, ctx)}) * 3600000)`;
      if (cn === "Duration.d" || cn === "Duration.days")
        return `((${requiredArg(cn, e.args, e.pos, ctx)}) * 86400000)`;
      if (cn === "Bytes.from-text")
        return `_s.bytesFromText(${requiredArg(cn, e.args, e.pos, ctx)})`;
      if (cn === "Bytes.from-base64")
        return `_s.bytesFromBase64(${requiredArg(cn, e.args, e.pos, ctx)})`;
      if (cn === "Bytes.from-bytes")
        return `_s.bytesFromBytes(${requiredArg(cn, e.args, e.pos, ctx)})`;
      if (cn === "EffectId.none") return `""`;
      if (cn === "Decoder.Json") {
        const t = decodedType(e.args[0]);
        const check = t && ctx.gen.decoders.decoderOf(t);
        if (check === undefined || check === null) return `"json"`;
        if (!ctx.ofRequest) ctx.gen.heldDecoders.add(check);
        return check;
      }
      if (cn === "Decoder.Text") return `"text"`;
      if (cn === "Decoder.Bytes") return `"bytes"`;
      if (cn === "Decoder.None") return `"none"`;
      if (cn === "Decoder.Response") return `{ response: ${requiredArg(cn, e.args, e.pos, ctx)} }`;
      if (cn === "Decoder.Event") return `{ event: ${requiredArg(cn, e.args, e.pos, ctx)} }`;
      if (cn === "fmt") {
        const template = requiredArg(cn, e.args, e.pos, ctx);
        const rest = e.args.slice(1).map((a) => jsOfExpr(a, ctx));
        const shown = [template, ...rest].map((js, i) => shownOperandJs(js, e.args[i], ctx.gen));
        return `_s.fmt(${shown.join(", ")})`;
      }
      if (cn === "panic") return `_s.panic(${requiredArg(cn, e.args, e.pos, ctx)})`;
      if (cn === "prefers-dark") return `_s.prefersDark()`;
      if (cn === "random") return "_s.random()";
      if (cn === "file-url") return `_s.fileUrl(${requiredArg(cn, e.args, e.pos, ctx)})`;
      return fnCallJs(cn, e.args, ctx);
    }
    case "MethodCall": {
      return methodCallJs(e.receiver, e.method, e.args, ctx, e.keyKind, e.fragmentShape);
    }
    case "RecordLit": {
      const parts = e.fields.map((f) => `${propertyKey(f.name)}: ${jsOfExpr(f.value, ctx)}`);
      const record = `{ ${parts.join(", ")} }`;
      if (e.leftOut === "headers") return `{ ...${record}, headers: ${leftOutJs(e.leftOut)} }`;
      return e.leftOut ? withQueryAll(record, e.fields, ctx) : record;
    }
    case "ListLit": {
      if (!e.asSet) return `[${e.items.map((it) => jsOfExpr(it, ctx)).join(", ")}]`;
      const members = e.items.filter((it) => it.kind !== "Wildcard");
      const set = `_s.setOf([${members.map((it) => jsOfExpr(it, ctx)).join(", ")}])`;
      const anyIds = e.items.filter((it) => it.kind === "Wildcard" && it.wild === "any-id").length;
      const slotKeys = e.items.flatMap((it) =>
        it.kind === "Wildcard" && it.wild === "slot" ? [`[${jsOfExpr(it, ctx)}, true]`] : [],
      );
      const extra = [
        ...(anyIds === 0 ? [] : [`[_s.WILD_MEMBERS]: ${anyIds}`]),
        ...(slotKeys.length === 0 ? [] : [`[_s.WILD_SLOT_KEYS]: [${slotKeys.join(", ")}]`]),
      ];
      return extra.length === 0 ? set : `{ ...${set}, ${extra.join(", ")} }`;
    }
    case "TupleLit":
      return `[${e.items.map((it) => jsOfExpr(it, ctx)).join(", ")}]`;
    case "MapLit": {
      const anyIds: string[] = [];
      const slotKeys: string[] = [];
      const parts = e.entries.flatMap((en) => {
        const value = jsOfExpr(en.value, ctx);
        if (en.key.kind !== "Wildcard") {
          return [`[_s.entryKey(${jsOfExpr(en.key, ctx)})]: ${value}`];
        }
        if (en.key.wild === "slot") slotKeys.push(`[${jsOfExpr(en.key, ctx)}, ${value}]`);
        else anyIds.push(value);
        return [];
      });
      if (anyIds.length > 0) parts.push(`[_s.WILD_ENTRIES]: [${anyIds.join(", ")}]`);
      if (slotKeys.length > 0) parts.push(`[_s.WILD_SLOT_KEYS]: [${slotKeys.join(", ")}]`);
      return `{ ${parts.join(", ")} }`;
    }
    case "Wildcard":
      return e.wild === "any-id"
        ? `_s.wild("any-id")`
        : `_s.wild("slot", ${JSON.stringify(e.slot)})`;
    case "EmitExpr":
      return emitExprJs(e, ctx);
    case "MatchExpr":
    case "IfExpr":
    case "LetIn":
      return branchesJs(e, ctx, jsOfExpr);
    case "Variant":
      return variantJs(e.name, e.payload, ctx);
    case "TokenRef": {
      const pathJs = `[${e.path.map((p) => JSON.stringify(p)).join(", ")}]`;
      return `_s.token(${JSON.stringify(e.group)}, ${pathJs})`;
    }
  }
}

/** `fragmentFnCall` lowers this call and the checker checks it, so both read the bare name alike. */
export function fragmentCall(fn: string, arity: number, pos: Pos): Expr & { kind: "Call" } {
  return {
    kind: "Call",
    callee: fn,
    args: ["$1", "$2"].slice(0, arity).map((name) => ({ kind: "Ref", name, pos })),
    pos,
  };
}

export const KNOWN_METHODS: ReadonlySet<string> = new Set([
  "filter",
  "map",
  "flat-map",
  "size",
  "keys",
  "has",
  "toggle",
  "get",
  "get-or",
  "remove",
  "insert",
  "sort-by",
  "to-map", // List(T).to-map(expr) → Map(K, T)
  "group-by", // List(T).group-by(expr) → Map(K, List(T))
  "to-set", // List(T).to-set → Set(T)
  "fold",
  "show",
  "is-some",
  "is-none",
  "is-empty",
  "to-ms",
  "copy",
  "find",
  "push",
  "unique",
  "reverse",
  "join",
  "split",
  "contains",
  "starts-with",
  "ends-with",
  "length",
  "slice",
  "trim",
  "format",
  "plus",
  "minus",
  "diff",
  "concat", // List(T).concat(other)
  "prepend", // List(T).prepend(x)
  "chunk", // List(T).chunk(n)
  "zip", // List(T).zip(other)
  "merge", // Map(K,V).merge(other)
  "update", // Map(K,V).update(k, expr)  — $1 is the current value inside expr
  "add", // Set(T).add(x)
  "union", // Set(T).union(other)
  "intersect", // Set(T).intersect(other)
  "or", // Option(T).or(other) / Result(T,E).or(other)
  "map-err", // Result(T,E).map-err(expr)
  "replace", // Text.replace(from, to)
  "min", // Int/Float.min(b)
  "max", // Int/Float.max(b)
  "clamp", // Int/Float.clamp(lo, hi)
  "head", // List(T).head → Option(T)
  "tail", // List(T).tail → List(T)
  "last", // List(T).last → Option(T)
  "to-list", // Set(T).to-list / Option(T).to-list → List(T)
  "get-err", // Result(T,E).get-err → E (panics if Ok)
  "to-option", // Result(T,E).to-option → Option(T)
  "parse-int", // Text.parse-int → Option(Int)
  "parse-float", // Text.parse-float → Option(Float)
  "url-encode", // Text.url-encode → Text
  "abs", // Int/Float.abs
  "neg", // Int/Float.neg
  "floor", // Float.floor → Int
  "ceil", // Float.ceil → Int
  "round", // Float.round → Int (ties go up, toward +∞: (-2.5).round is -2)
  "sqrt", // Int/Float.sqrt → Float
  "log", // Int/Float.log → Float (natural logarithm)
  "exp", // Int/Float.exp → Float
  "pow", // Int/Float.pow(n)
  "to-float", // Int.to-float → Float
  "to-int", // Float.to-int → Int (truncated)
  "is-ok", // Result(T,E).is-ok → Bool
  "is-err", // Result(T,E).is-err → Bool
  "values", // Map(K,V).values → List(V)
  "entries", // Map(K,V).entries → List([K,V])
  "lower", // Text.lower → Text
  "upper", // Text.upper → Text
  "sort", // List(T).sort → List(T)
  "ms", // Time/Duration.ms → Int
]);

const urlEncodeJs = (js: string): string => `_s.percentEncoded(String((${js}) ?? ""))`;

type MemberRead = (js: string, e: Expr & { kind: "FieldAccess" }, gen: GenCtx) => string;

/** What a member written with no parentheses lowers to, given the JavaScript of what it is read on. */
const MEMBER_READS: ReadonlyMap<string, MemberRead> = new Map<string, MemberRead>([
  ["get", (js) => `_s.unwrap(${js})`],
  ["is-some", (js) => `(_s.variantIs(${js}, "Some"))`],
  ["is-none", (js) => `(_s.variantIs(${js}, "None"))`],
  ["is-ok", (js) => `(_s.variantIs(${js}, "Ok"))`],
  ["is-err", (js) => `(_s.variantIs(${js}, "Err"))`],
  ["keys", (js, e) => `_s.mapKeys(${js}${keyKindArg(e.keyKind)})`],
  ["values", (js) => `_s.mapValues(${js})`],
  ["entries", (js, e) => `_s.mapEntries(${js}${keyKindArg(e.keyKind)})`],
  ["size", (js) => `_s.mapSize(${js})`],
  ["to-ms", (js) => `(${js})`],
  ["ms", (js) => `(${js})`],
  ["show", (js, e, gen) => showJs(js, e.base, gen)],
  ["length", (js) => `((${js}) ?? "").length`],
  ["is-empty", (js) => `_s.isEmpty(${js})`],
  ["lower", (js) => `(String((${js}) ?? "")).toLowerCase()`],
  ["upper", (js) => `(String((${js}) ?? "")).toUpperCase()`],
  ["trim", (js) => `(String((${js}) ?? "")).trim()`],
  ["unique", (js) => `_s.listUnique(${js})`],
  ["reverse", (js) => `[...((${js}) ?? [])].reverse()`],
  ["sort", (js) => `_s.listSort(${js})`],
  ["head", (js) => `_s.listHead(${js})`],
  ["tail", (js) => `_s.listTail(${js})`],
  ["last", (js) => `_s.listLast(${js})`],
  ["to-set", (js) => `_s.setOf(${js})`],
  ["to-list", (js, e) => `_s.toList(${js}${keyKindArg(e.keyKind)})`],
  ["get-err", (js) => `_s.getErr(${js})`],
  ["to-option", (js) => `_s.toOption(${js})`],
  ["parse-int", (js) => readingJs("Int", js)],
  ["parse-float", (js) => readingJs("Float", js)],
  ["url-encode", urlEncodeJs],
  ["abs", (js) => `Math.abs(${js})`],
  ["neg", (js) => `(-(${js}))`],
  ["floor", (js) => `Math.floor(${js})`],
  ["ceil", (js) => `Math.ceil(${js})`],
  ["round", (js) => `Math.round(${js})`],
  ["sqrt", (js) => `Math.sqrt(${js})`],
  ["log", (js) => `Math.log(${js})`],
  ["exp", (js) => `Math.exp(${js})`],
  ["to-float", (js) => `(${js})`],
  ["to-int", (js) => `Math.trunc(${js})`],
]);

export const FIELD_ACCESS_SHORTCUTS: ReadonlySet<string> = new Set(MEMBER_READS.keys());

export const KNOWN_MEMBERS: ReadonlySet<string> = new Set([
  ...KNOWN_METHODS,
  ...FIELD_ACCESS_SHORTCUTS,
]);

function keyKindArg(kind: KeyKind | undefined): string {
  return kind ? `, ${JSON.stringify(kind)}` : "";
}

/**
 * `js` as the text it shows, by the shape the checker recorded where `e` is shown. A text literal
 * shows as itself.
 */
export function showJs(js: string, e: Expr | undefined, gen: GenCtx): string {
  if (e?.kind === "Str") return js;
  const shape = e?.showShape;
  return shape ? `_s.show(${js}, ${gen.showShapes.nameOf(shape)})` : `_s.show(${js})`;
}

/** The map or record `js` with each of its values as `showAttrJs` writes one. */
export function showEachJs(js: string, e: Expr, gen: GenCtx): string {
  return shapedCallJs("showEach", js, e, gen);
}

/** The ARIA value `js` as the text it shows, by the shape recorded at `e`, or nullish as it is. */
export function showAttrJs(js: string, e: Expr, gen: GenCtx): string {
  if (e.kind === "Str") return js;
  return shapedCallJs("showAttr", js, e, gen);
}

function shapedCallJs(member: string, js: string, e: Expr, gen: GenCtx): string {
  const shape = e.showShape;
  return shape ? `_s.${member}(${js}, ${gen.showShapes.nameOf(shape)})` : `_s.${member}(${js})`;
}

// Passed through unshown when there is no shape, since a number `+` reads the operand as a number.
function shownOperandJs(js: string, e: Expr | undefined, gen: GenCtx): string {
  return e?.showShape ? showJs(js, e, gen) : js;
}

/** The fn a fragment is the bare name of. */
function fragmentFn(a: Expr, ctx: EvalCtx): FnDef | undefined {
  if (a.kind !== "Ref" || ctx.localBinds.has(a.name)) return undefined;
  if (ctx.gen.slots.some((s) => s.name === a.name)) return undefined;
  return ctx.gen.fns.find((f) => f.name === a.name);
}

function fragmentFnCall(method: string, index: number, a: Expr, ctx: EvalCtx): Expr | null {
  if (fragmentArgument(method)?.index !== index) return null;
  const fn = fragmentFn(a, ctx);
  return fn ? fragmentCall(fn.name, fn.params.length, a.pos) : null;
}

export function methodCallJs(
  recv: Expr,
  method: string,
  written: Expr[],
  ctx: EvalCtx,
  keyKind?: KeyKind,
  shape?: FragmentShape,
  updated?: Place,
): string {
  if (
    method === RUN_REDUCER &&
    callsBuiltin(method, (name) => ctx.gen.fns.some((f) => f.name === name))
  ) {
    return `_s.runReducerStep(App, ${jsOfExpr(recv, ctx)}, ${JSON.stringify(reducerNameArg(written[0]))}, _event)`;
  }
  const args = written.map((a, i) => fragmentFnCall(method, i, a, ctx) ?? a);
  const one = childCtx(ctx);
  const p1 = declareBind(one, "$1");
  const two = childCtx(one);
  const p2 = declareBind(two, "$2");

  const own = updated ? `, ${updated.own}` : "";
  const recvJs = updated
    ? backToPlaceJs(recv, ctx, updated)
    : (readsWithin(method) ? readJs : jsOfExpr)(recv, ctx);
  const takenApart = `const ${p1} = __x[0]; const ${p2} = __x[1];`;
  const isPair = "(Array.isArray(__x) && __x.length === 2)";
  const binds: Record<FragmentShape, string> = {
    pair: takenApart,
    "key-value": takenApart,
    // `_s.filter` hands a Set held as object keys each `[member, true]` entry, but a Set a host
    // handed over as an array, such as a provider's value, each element itself.
    key: `const ${p1} = ${isPair} ? __x[0] : __x;`,
    value: `const ${p1} = __x;`,
    undecided: `const _isPair = ${isPair}; const ${p1} = _isPair ? __x[0] : __x; const ${p2} = _isPair ? __x[1] : (__y !== undefined ? __y : __x);`,
  };
  const decided = shape ?? "undecided";
  const argFnList = (a: Expr): string =>
    `((__x, __y) => { ${binds[decided]} return ${jsOfExpr(a, decided === "value" || decided === "key" ? one : two)}; })`;
  const argRaw = (a: Expr): string => jsOfExpr(a, ctx);

  switch (method) {
    case "filter":
      return `_s.filter(${recvJs}, ${argFnList(args[0]!)}${keyKindArg(keyKind)})`;
    case "map":
      return `_s.mapOver(${recvJs}, ${argFnList(args[0]!)}${keyKindArg(keyKind)})`;
    case "flat-map":
      // Option(T).flat-map(f): Some(v) -> f(v) (which itself returns Option), None -> None.
      return `_s.flatMapOption(${recvJs}, ${fragmentArrowJs([p1], jsOfExpr(args[0]!, one))})`;
    case "size":
      return `_s.mapSize(${recvJs})`;
    case "keys":
      return `_s.mapKeys(${recvJs}${keyKindArg(keyKind)})`;
    case "has":
      return `_s.setHas(${recvJs}, ${argRaw(args[0]!)})`;
    case "toggle":
      return `_s.setToggle(${recvJs}, ${argRaw(args[0]!)}${own})`;
    case "get":
      if (args.length === 0) return `_s.unwrap(${recvJs})`;
      return `((_v) => _v === undefined ? _s.None : _s.Some(_v))(${lentJs(recv, ctx, `_s.mapGet(${recvJs}, ${argRaw(args[0]!)})`)})`;
    case "get-or":
      if (args.length === 1) {
        return `_s.getOr(${recvJs}, ${argRaw(args[0]!)})`;
      }
      return `_s.mapGetOr(${recvJs}, ${argRaw(args[0]!)}, ${argRaw(args[1]!)})`;
    case "remove":
      return `_s.mapRemove(${recvJs}, ${argRaw(args[0]!)}${own})`;
    case "insert":
      return `_s.mapInsert(${recvJs}, ${argRaw(args[0]!)}, ${argRaw(args[1]!)}${own})`;
    case "sort-by":
      return `_s.listSortBy(${recvJs}, ${argFnList(args[0]!)})`;
    case "to-map":
      return `_s.listToMap(${recvJs}, ${argFnList(args[0]!)})`;
    case "group-by":
      return `_s.listGroupBy(${recvJs}, ${argFnList(args[0]!)})`;
    case "to-set":
      return `_s.setOf(${recvJs})`;
    case "fold":
      return `_s.listFold(${recvJs}, ${argRaw(args[0]!)}, ${foldStepJs(written[1]!, args[1]!, two, p1, p2)})`;
    case "show":
      return showJs(recvJs, recv, ctx.gen);
    case "is-some":
      return `_s.variantIs(${recvJs}, "Some")`;
    case "is-none":
      return `_s.variantIs(${recvJs}, "None")`;
    case "is-empty":
      return `_s.isEmpty(${recvJs})`;
    case "to-ms":
      return `(${recvJs})`;
    case "copy":
      if (args[0] && args[0].kind === "RecordLit") {
        return `_s.recordCopy(${recvJs}, ${jsOfExpr(args[0], ctx)})`;
      }
      return `_s.recordCopy(${recvJs}, {})`;
    case "find":
      return `_s.listFind(${recvJs}, ${argFnList(args[0]!)})`;
    case "push":
      return updated
        ? `_s.listPush(${recvJs}, ${argRaw(args[0]!)}${own})`
        : `[...(${recvJs} ?? []), ${argRaw(args[0]!)}]`;
    case "unique":
      return `_s.listUnique(${recvJs})`;
    case "reverse":
      return `[...(${recvJs} ?? [])].reverse()`;
    case "join":
      return `((${recvJs}) ?? []).join(${argRaw(args[0]!)})`;
    case "split":
      return `((${recvJs}) ?? "").split(${argRaw(args[0]!)})`;
    case "contains":
      return `_s.contains(${recvJs}, ${argRaw(args[0]!)})`;
    case "starts-with":
      return `((${recvJs}) ?? "").startsWith(${argRaw(args[0]!)})`;
    case "ends-with":
      return `((${recvJs}) ?? "").endsWith(${argRaw(args[0]!)})`;
    case "length":
      return `((${recvJs}) || "").length`;
    case "slice":
      return `((${recvJs}) || "").slice(${args.map(argRaw).join(", ")})`;
    case "trim":
      return `((${recvJs}) || "").trim()`;
    case "format":
      return `_s.formatTime(${recvJs}, ${argRaw(args[0]!)})`;
    case "plus":
      // Time.plus(duration): a Time and a Duration are both stored as raw ms numbers.
      return `((${recvJs}) + (${argRaw(args[0]!)}))`;
    case "minus":
      return `((${recvJs}) - (${argRaw(args[0]!)}))`;
    case "diff":
      // Polymorphic: Time → the receiver minus the argument; Set(T) → set difference.
      return `_s.diff(${recvJs}, ${argRaw(args[0]!)})`;
    case "concat":
      return `[...((${recvJs}) ?? []), ...((${argRaw(args[0]!)}) ?? [])]`;
    case "prepend":
      return `[${argRaw(args[0]!)}, ...((${recvJs}) ?? [])]`;
    case "chunk":
      return `_s.listChunk(${recvJs}, ${argRaw(args[0]!)})`;
    case "zip":
      return `_s.listZip(${recvJs}, ${argRaw(args[0]!)})`;
    case "merge":
      return `({ ...((${recvJs}) ?? {}), ...((${argRaw(args[0]!)}) ?? {}) })`;
    case "update":
      // Within expr, $1 is the current value.
      return `_s.mapUpdate(${recvJs}, ${argRaw(args[0]!)}, ${fragmentArrowJs([p1], jsOfExpr(args[1]!, one))}${own})`;
    case "add":
      return `_s.setAdd(${recvJs}, ${argRaw(args[0]!)}${own})`;
    case "union":
      return `_s.setUnion(${recvJs}, ${argRaw(args[0]!)})`;
    case "intersect":
      return `_s.setIntersect(${recvJs}, ${argRaw(args[0]!)})`;
    case "or":
      return `_s.or(${recvJs}, ${argRaw(args[0]!)})`;
    case "map-err":
      // Within expr, $1 is the current Err payload.
      return `_s.mapErr(${recvJs}, ${fragmentArrowJs([p1], jsOfExpr(args[0]!, one))})`;
    case "replace":
      // `replaceAll` reads a string replacement as a pattern (`$$`, `$&`) but inserts a replacer's
      // return as written. `to` is read once, before the scan: a thunk would re-read it per match.
      // Inline rather than an `_s` helper, which every app would ship.
      return `String((${recvJs}) ?? "").replaceAll(${argRaw(args[0]!)}, ((__to) => () => __to)(String(${argRaw(args[1]!)})))`;
    case "min":
      return `Math.min((${recvJs}), (${argRaw(args[0]!)}))`;
    case "max":
      return `Math.max((${recvJs}), (${argRaw(args[0]!)}))`;
    case "clamp":
      return `Math.min(Math.max((${recvJs}), (${argRaw(args[0]!)})), (${argRaw(args[1]!)}))`;
    case "is-ok":
      return `(_s.variantIs(${recvJs}, "Ok"))`;
    case "is-err":
      return `(_s.variantIs(${recvJs}, "Err"))`;
    case "values":
      return `_s.mapValues(${recvJs})`;
    case "entries":
      return `_s.mapEntries(${recvJs}${keyKindArg(keyKind)})`;
    case "lower":
      return `(String((${recvJs}) ?? "")).toLowerCase()`;
    case "upper":
      return `(String((${recvJs}) ?? "")).toUpperCase()`;
    case "sort":
      return `_s.listSort(${recvJs})`;
    case "ms":
      return `(${recvJs})`;
    case "head":
      return `_s.listHead(${recvJs})`;
    case "tail":
      return `_s.listTail(${recvJs})`;
    case "last":
      return `_s.listLast(${recvJs})`;
    case "to-list":
      return `_s.toList(${recvJs}${keyKindArg(keyKind)})`;
    case "get-err":
      return `_s.getErr(${recvJs})`;
    case "to-option":
      return `_s.toOption(${recvJs})`;
    case "parse-int":
      return readingJs("Int", recvJs);
    case "parse-float":
      return readingJs("Float", recvJs);
    case "url-encode":
      return urlEncodeJs(recvJs);
    case "abs":
      return `Math.abs(${recvJs})`;
    case "floor":
      return `Math.floor(${recvJs})`;
    case "ceil":
      return `Math.ceil(${recvJs})`;
    case "round":
      return `Math.round(${recvJs})`;
    case "sqrt":
      return `Math.sqrt(${recvJs})`;
    case "log":
      return `Math.log(${recvJs})`;
    case "exp":
      return `Math.exp(${recvJs})`;
    case "pow":
      return `((${recvJs}) ** (${argRaw(args[0]!)}))`;
    case "neg":
      return `(-(${recvJs}))`;
    case "to-float":
      return `(${recvJs})`;
    case "to-int":
      return `Math.trunc(${recvJs})`;
    default:
      return `(${recvJs}).${jsProperty(method)}(${args.map(argRaw).join(", ")})`;
  }
}

/** `js`, what `e` reads or something in it, on its way out of where `e` reads it. */
function lentJs(e: Expr, ctx: EvalCtx, js: string): string {
  const own = ownerOf(e, ctx);
  return own === undefined ? js : `_s.lent(${own}, ${js})`;
}

/**
 * A `fold`'s step, from the accumulator `acc` and the element `elem` to the next accumulator, for
 * `written`, which `body` is the call of where it names a fn.
 */
function foldStepJs(written: Expr, body: Expr, ctx: EvalCtx, acc: string, elem: string): string {
  const fn = fragmentFn(written, ctx);
  if (fn && updatesItsAccumulator(fn, ctx.gen)) {
    ctx.gen.foldSteps.add(fn);
    return foldStepVar(fn.name);
  }
  return updatesAccumulator(body, ctx, acc)
    ? updateStepJs(body, ctx, acc, elem)
    : fragmentArrowJs([acc, elem], jsOfExpr(body, ctx));
}

function updatesItsAccumulator(fn: FnDef, gen: GenCtx): boolean {
  const [acc, elem, ...more] = fn.params;
  if (!acc || !elem || more.length > 0) return false;
  const inFn = fnEvalCtx(fn, gen);
  return updatesAccumulator(fn.body, inFn, bindRef(inFn, acc.name));
}

/**
 * `fn` as the step of a `fold`, for its accumulator to be updated in the copy an earlier step made,
 * which a call of the fn could not do: it has no way to say who holds what it is handed.
 */
export function foldStepOfFn(fn: FnDef, gen: GenCtx): string {
  const inFn = fnEvalCtx(fn, gen);
  const [acc = "", elem = ""] = fn.params.map((p) => bindRef(inFn, p.name));
  return `const ${foldStepVar(fn.name)} = ${updateStepJs(fn.body, inFn, acc, elem)};`;
}

const ownerOfAccumulator = (acc: string): string => `_own${acc}`;

function updatesAccumulator(body: Expr, ctx: EvalCtx, acc: string): boolean {
  return endsInUpdate(body, placeOfAccumulator(acc, ctx, ownerOfAccumulator(acc)).isIn);
}

/** The step to `body`, which updates the accumulator, made in the copy an earlier step made. */
function updateStepJs(body: Expr, ctx: EvalCtx, acc: string, elem: string): string {
  const own = ownerOfAccumulator(acc);
  const place = placeOfAccumulator(acc, ctx, own);
  const inner = childCtx(ctx);
  inner.owners = {
    slots: ctx.owners?.slots ?? new Map(),
    binds: new Map([...(ctx.owners?.binds ?? []), [acc, own]]),
  };
  return fragmentArrowJs([acc, elem, own], backToPlaceJs(body, inner, place));
}

export function variantJs(name: string, payload: Expr[], ctx: EvalCtx): string {
  // Treat capital-letter bare ident as a variant tag (already in payload form).
  if (payload.length === 0) {
    if (name === "None") return `_s.None`;
    return `({ ${VARIANT_TAG_FIELD}: ${JSON.stringify(name)} })`;
  }
  if (name === "Some") return `_s.Some(${jsOfExpr(payload[0]!, ctx)})`;
  if (name === "Ok") return `_s.Ok(${jsOfExpr(payload[0]!, ctx)})`;
  if (name === "Err") return `_s.Err(${jsOfExpr(payload[0]!, ctx)})`;
  return `_s.variant(${JSON.stringify(name)}, ${payload.map((p) => jsOfExpr(p, ctx)).join(", ")})`;
}

export function emitExprJs(e: Expr & { kind: "EmitExpr" }, ctx: EvalCtx): string {
  const { binds, record } = reducerEmitJs(e, ctx);
  const spec = `_effects[${JSON.stringify(e.effect)}]`;
  return `((() => { ${binds}const __e = ${record}; _emits.push(__e); return (__e.id = _s.emitId(${spec}, __e)); })())`;
}

export function slotReadJs(name: string, pendingWrites: PendingWrites): string {
  const key = JSON.stringify(name);
  return pendingWrites?.has(name)
    ? `(Object.hasOwn(_next, ${key}) ? _next[${key}] : _live[${key}])`
    : `_live[${key}]`;
}

/** One argument of a call to `effect`, with the name of each reducer it names in place of a read. */
export function effectArgJs(effect: string, arg: Expr, ctx: EvalCtx): string {
  switch (arg.kind) {
    case "MatchExpr":
    case "IfExpr":
    case "LetIn":
      return branchesJs(arg, ctx, (branch, inner) => effectArgJs(effect, branch, inner));
    case "RecordLit": {
      const parts = arg.fields.map(({ name, value }) => {
        const named = value.kind === "Ref" && fieldNamesReducer(effect, name);
        return `${propertyKey(name)}: ${named ? JSON.stringify(value.name) : jsOfExpr(value, ctx)}`;
      });
      return `{ ${parts.join(", ")} }`;
    }
    default:
      return jsOfExpr(arg, ctx);
  }
}

export function reducerEmitJs(
  { effect, args, refetch }: Emitted,
  ctx: EvalCtx,
): { binds: string; record: string } {
  const effectJson = JSON.stringify(effect);
  const how = refetch ? ", refetch: true" : "";
  const argsJs = args.map((a) => effectArgJs(effect, a, ctx));
  const key = policyKey(ctx.gen.effects.find((d) => d.name === effect)?.policy);
  if (key === undefined) {
    return { binds: "", record: `{ effect: ${effectJson}, args: [${argsJs.join(", ")}]${how} }` };
  }
  const argBinds = argsJs.map((js, i) => `const __a${i} = ${js};`).join(" ");
  const argRefs = args.map((_, i) => `__a${i}`).join(", ");
  const inputRef = args[0] ? "__a0" : "null";
  const keyJs = `${policyKeyOfJs(key, ctx.gen, ctx.pendingWrites)}(${inputRef})`;
  return {
    binds: `${argBinds} const __k = ${keyJs}; `,
    record: `{ effect: ${effectJson}, args: [${argRefs}], key: __k${how} }`,
  };
}

export function policyKeyOfJs(key: Expr, gen: GenCtx, pendingWrites?: PendingWrites): string {
  const keyCtx = makeEvalCtx(gen, ["$1"], pendingWrites);
  return `((${bindRef(keyCtx, "$1")}) => _s.entryKey(${jsOfExpr(key, keyCtx)}))`;
}

/** Lowers a value that takes one of its branches, reading each branch with `branchJs`. */
function branchesJs(
  e: Expr & { kind: "MatchExpr" | "IfExpr" | "LetIn" },
  ctx: EvalCtx,
  branchJs: (branch: Expr, inner: EvalCtx) => string,
): string {
  switch (e.kind) {
    case "IfExpr":
      return `((${jsOfExpr(e.cond, ctx)}) ? (${branchJs(e.consequent, ctx)}) : (${branchJs(e.alternate, ctx)}))`;
    case "LetIn": {
      const inner = addBind(ctx, e.name);
      return `(() => { const ${bindRef(inner, e.name)} = ${jsOfExpr(e.value, ctx)}; return ${branchJs(e.body, inner)}; })()`;
    }
    case "MatchExpr": {
      // A miss panics rather than let `undefined` reach a slot or a render.
      const miss = JSON.stringify(`No arm of the match at ${placeOf(e.pos)} matches its value`);
      return matchValueJs(
        jsOfExpr(e.scrutinee, ctx),
        e.arms,
        ctx,
        (arm, inner) => branchJs(arm.body, inner),
        `_s.panic(${miss})`,
      );
    }
  }
}

/** The name a match binds its scrutinee to, so every arm tests the one value it evaluated to. */
const MATCHED = "_v";

export function matchValueJs<A extends { pattern: Pattern }>(
  scrutinee: string,
  arms: readonly A[],
  ctx: EvalCtx,
  value: (arm: A, inner: EvalCtx) => string,
  fallback: string,
): string {
  const armsJs = matchArmsJs(arms, ctx, { kind: "return", value });
  return `((${MATCHED}) => { ${armsJs} return ${fallback}; })(${scrutinee})`;
}

/** A match statement: a block named `label` around its arms, each of which runs and leaves it. */
export function matchStmtJs<A extends { pattern: Pattern }>(
  scrutinee: string,
  arms: readonly A[],
  ctx: EvalCtx,
  run: (arm: A, inner: EvalCtx) => string,
  label: string,
): string {
  const armsJs = matchArmsJs(arms, ctx, { kind: "break", run, label });
  return `${label}: { const ${MATCHED} = ${scrutinee};\n  ${armsJs}\n}`;
}

/** How an arm leaves the match once it is done, so the arms after it are never tried. */
type ArmExit<A> =
  | { kind: "return"; value: (arm: A, inner: EvalCtx) => string }
  | { kind: "break"; run: (arm: A, inner: EvalCtx) => string; label: string };

/**
 * One `if` per arm, side by side rather than each in the `else` of the one before it, so the
 * output nests no deeper for 1,000 arms than for 2. Each arm's exit is written here, so no
 * caller can leave one out and let the next arm run too.
 */
function matchArmsJs<A extends { pattern: Pattern }>(
  arms: readonly A[],
  ctx: EvalCtx,
  exit: ArmExit<A>,
): string {
  return arms
    .map((arm) => {
      const { guard, binds, inner } = patternArm(arm.pattern, ctx);
      const then =
        exit.kind === "return"
          ? ` return ${exit.value(arm, inner)}; }`
          : `\n  ${exit.run(arm, inner)}\n  break ${exit.label};\n}`;
      return `if (${guard}) {${binds === "" ? "" : ` ${binds}`}${then}`;
    })
    .join(" ");
}

function patternArm(p: Pattern, ctx: EvalCtx): { guard: string; binds: string; inner: EvalCtx } {
  const inner = childCtx(ctx);
  const guards: string[] = [];
  const binds: string[] = [];
  walkPattern(p, MATCHED, inner, guards, binds);
  return {
    guard: guards.length === 0 ? "true" : guards.join(" && "),
    binds: binds.join(" "),
    inner,
  };
}

function walkPattern(
  p: Pattern,
  accessor: string,
  inner: EvalCtx,
  guards: string[],
  binds: string[],
): void {
  switch (p.kind) {
    case "PWildcard":
      return;
    case "PBind":
      binds.push(`const ${declareBind(inner, p.name)} = ${accessor};`);
      return;
    case "PVariant":
      guards.push(`_s.variantIs(${accessor}, ${JSON.stringify(p.name)})`);
      for (let i = 0; i < p.binds.length; i++) {
        const name = p.binds[i]!;
        if (name === "_") continue;
        binds.push(
          `const ${declareBind(inner, name)} = (${accessor})[${JSON.stringify(`_${i}`)}];`,
        );
      }
      return;
    case "PTuple":
      guards.push(`Array.isArray(${accessor})`, `(${accessor}).length === ${p.items.length}`);
      for (let i = 0; i < p.items.length; i++) {
        walkPattern(p.items[i]!, `(${accessor})[${i}]`, inner, guards, binds);
      }
      return;
    default: {
      const _exhaustive: never = p;
      throw new Error(`unreachable pattern kind: ${(_exhaustive as Pattern).kind}`);
    }
  }
}
