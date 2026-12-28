import { isOpaque, recordFieldType, unaliasType } from "../assignable.ts";
import type { EffectDef, Expr, SentAs, TypeExpr } from "../ast.ts";
import { requestSchema } from "../capabilities.ts";
import type { Ctx, SymbolTable } from "./context.ts";
import { inferType } from "./infer.ts";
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

/**
 * Notes the type of the body `eff` sends on each expression its `map-request`, `e`, ends in, and in
 * a literal on each its `body` ends in, so a branch is sent by its own type.
 */
export function noteSentRequest(e: Expr, eff: EffectDef, sym: SymbolTable, scope: Ctx): void {
  if (!sendsBody(eff)) return;
  forEachEnd(e, sym, scope, (end, ctx) => {
    const literal = namedFields(end);
    if (!literal) {
      const sent = sentRequest(inferType(end, sym, ctx), sym);
      if (sent) end.sentAs = sent;
      return;
    }
    const body = literal.named.find((f) => f.name === "body")?.value;
    if (!body) return;
    forEachEnd(body, sym, ctx, (bodyEnd, inner) => {
      bodyEnd.sentAs = { part: "body", type: inferType(bodyEnd, sym, inner) };
    });
  });
}
