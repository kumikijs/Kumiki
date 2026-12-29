import {
  assignable,
  isOpaque,
  joinedTypes,
  recordFieldType,
  typeToString,
  unaliasType,
  type WrittenVariant,
  writtenVariants,
} from "../assignable.ts";
import type { EffectDef, Expr, Pos, SentAs, TypeExpr } from "../ast.ts";
import { requestSchema } from "../capabilities.ts";
import { isHttpBody, sameJson } from "../json-shape.ts";
import { HTTP_BODY_TAGS } from "../stdlib-types.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { appliedTo, inferType } from "./infer.ts";
import { forEachEnd, namedFields } from "./request-fields.ts";

/** How a request of type `type` is sent, or `undefined` for one that has no body. */
function sentRequest(type: TypeExpr | null, sym: SymbolTable): SentAs | undefined {
  const known = unaliasType(type, sym);
  if (isOpaque(type, sym) || known?.kind !== "TypeRecord") return { part: "request", type: null };
  const body = recordFieldType(known, "body");
  return body ? { part: "request", type: body } : undefined;
}

const sendsBody = (eff: EffectDef): boolean =>
  requestSchema(eff.cap, [])?.fields.some((f) => f.name === "body") ?? false;

/** Notes on an effect whose input is the request the type of the body it sends. */
export function noteSentInput(eff: EffectDef, sym: SymbolTable): void {
  const sent = sendsBody(eff) ? sentRequest(eff.inType, sym) : undefined;
  if (sent) eff.sentAs = sent;
}

/** What a value written as a variant is where JSON writes it one way for each of two types. */
type Refuse = (value: string, a: TypeExpr, b: TypeExpr) => void;

/**
 * Notes on each expression that the request `e` builds sends the type JSON writes it by: a branch,
 * a field and an item each by its own. E0250 where JSON writes a value one way for one type it may
 * be of and another way for another.
 */
export function noteSentRequest(
  e: Expr,
  eff: EffectDef,
  sym: SymbolTable,
  scope: Ctx,
  errors: KumikiError[],
): void {
  if (!sendsBody(eff)) return;
  const refuseAt = (pos: Pos): Refuse => {
    let refused = false;
    return (value, a, b) => {
      if (!refused) errors.push(undecidedJson(value, a, b, pos));
      refused = true;
    };
  };

  const noteValue = (value: Expr, valueScope: Ctx): void =>
    forEachEnd(value, sym, valueScope, (end, ctx) => {
      if (end.kind === "RecordLit") for (const f of end.fields) noteValue(f.value, ctx);
      else if (end.kind === "ListLit" || end.kind === "TupleLit") {
        for (const item of end.items) noteValue(item, ctx);
      } else {
        const type = inferType(end, sym, ctx);
        end.sentAs = { part: "value", type: type && jsonType(type, sym, refuseAt(end.pos)) };
      }
    });

  const noteBody = (body: Expr, bodyScope: Ctx): void =>
    forEachEnd(body, sym, bodyScope, (end, ctx) => {
      if (end.kind === "RecordLit" || end.kind === "ListLit" || end.kind === "TupleLit") {
        noteValue(end, ctx);
      } else if (end.kind === "Variant" && HTTP_BODY_TAGS.has(end.name)) {
        const [json] = end.name === "Json" ? end.payload : [];
        if (json) noteValue(json, ctx);
      } else {
        const type = inferType(end, sym, ctx);
        end.sentAs = { part: "body", type: type && bodyType(type, sym, refuseAt(end.pos)) };
      }
    });

  forEachEnd(e, sym, scope, (end, ctx) => {
    const literal = namedFields(end);
    if (literal) {
      const body = literal.named.find((f) => f.name === "body")?.value;
      if (body) noteBody(body, ctx);
      return;
    }
    const sent = sentRequest(inferType(end, sym, ctx), sym);
    if (!sent) return;
    const type = sent.type && bodyType(sent.type, sym, refuseAt(end.pos));
    end.sentAs = { ...sent, type };
  });
}

/** `jsonType` of a body, whose own tag says how it is sent, whichever union declares it. */
function bodyType(t: TypeExpr, sym: SymbolTable, refuse: Refuse): TypeExpr {
  const isSentByTag =
    t.kind === "TypeUnion" && t.variants.every((variant) => HTTP_BODY_TAGS.has(variant.name));
  return isSentByTag
    ? withParts(t, (part) => jsonType(part, sym, refuse))
    : jsonType(t, sym, refuse);
}

/**
 * `t` with each place a value was written at as a variant read as a union that declares it, which is
 * what decides its JSON. `refuse` is told of a place that two types write in two forms.
 */
function jsonType(t: TypeExpr, sym: SymbolTable, refuse: Refuse): TypeExpr {
  const joined = joinedTypes(t);
  if (joined) refuse("this value", ...joined);
  const read = withParts(t, (part) => jsonType(part, sym, refuse));
  const written = writtenVariants(t);
  if (written === undefined) return read;
  const declared = unionsHolding(written, sym);
  // Read as an `Option` or a `Result`, it is of that type as well as of the program's own.
  const [type, ...others] = t.kind === "TypeUnion" ? declared : [read, ...declared];
  if (type === undefined) return read;
  const other = others.find((o) => !sameJson(type, o, sym));
  if (other) refuse(written.map((v) => `"${v.tag}"`).join(" or "), type, other);
  return type;
}

function withParts(t: TypeExpr, read: (part: TypeExpr) => TypeExpr): TypeExpr {
  switch (t.kind) {
    case "TypeApp":
      return { ...t, args: t.args.map(read) };
    case "TypeRecord":
      return { ...t, fields: t.fields.map((f) => ({ ...f, type: read(f.type) })) };
    case "TypeUnion":
      return { ...t, variants: t.variants.map((v) => ({ ...v, payloads: v.payloads.map(read) })) };
    default:
      return t;
  }
}

/** The unions that declare each variant of `written` and hold its payloads, or, with none, that declare them. */
function unionsHolding(written: readonly WrittenVariant[], sym: SymbolTable): readonly TypeExpr[] {
  const [first] = written;
  if (first === undefined) return [];
  const declaring = (sym.unionsByTag.get(first.tag) ?? []).flatMap((union) => {
    const type = union.kind === "TypeApp" ? appliedTo(union, written, sym, union.pos) : union;
    const shape = unaliasType(type, sym);
    if (type === null || isHttpBody(type) || shape?.kind !== "TypeUnion") return [];
    const declares = ({ tag, payloads }: WrittenVariant): boolean =>
      shape.variants.some((v) => v.name === tag && v.payloads.length === payloads.length);
    return written.every(declares) ? [type] : [];
  });
  const holding = declaring.filter((union) =>
    written.every(({ tag, payloads }) => {
      const variants = [{ name: tag, payloads: [...payloads], pos: union.pos }];
      return assignable({ kind: "TypeUnion", variants, pos: union.pos }, union, sym);
    }),
  );
  return holding.length > 0 ? holding : declaring;
}

function undecidedJson(value: string, a: TypeExpr, b: TypeExpr, pos: Pos): KumikiError {
  const name = (t: TypeExpr): string => (t.kind === "TypeApp" ? t.name : typeToString(t));
  return {
    code: "E0250",
    kind: "undecided-json",
    message: `JSON writes ${value} one way for ${name(a)} and another for ${name(b)}, and nothing here says which it is: build it in a fn whose result type is the one meant (see docs/spec/http.md)`,
    pos,
  };
}
