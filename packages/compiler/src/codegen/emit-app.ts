import type { AppDef, Expr } from "../ast.ts";
import { renews, type StatusHandler, statusHandlersOf } from "../status-handlers.ts";
import { cannotThrow } from "./cannot-throw.ts";
import { type EvalCtx, type GenCtx, makeEvalCtx } from "./context.ts";
import { effectArgJs, jsOfExpr } from "./expr.ts";

/** The fields of `http` that name an effect to run before a request is sent again. */
export function renewingHandlers(
  http: AppDef["http"],
  { reducers, effects }: Pick<GenCtx, "reducers" | "effects">,
): StatusHandler[] {
  const names = (defs: readonly { name: string }[]) => new Set(defs.map((d) => d.name));
  const [ofReducers, ofEffects] = [names(reducers), names(effects)];
  return statusHandlersOf(http).filter((handler) => renews(handler, ofReducers, ofEffects));
}

export function httpConfigJs(http: AppDef["http"], gen: GenCtx): string {
  if (!http) return "const _http = undefined;";
  const ctx = makeEvalCtx(gen, new Set());
  const fields: string[] = [];
  if (http.baseUrl) fields.push(`get baseUrl() { return ${jsOfExpr(http.baseUrl, ctx)}; }`);
  if (http.headers) fields.push(`headers: () => (${jsOfExpr(http.headers, ctx)})`);
  if (http.timeout) fields.push(`get timeout() { return ${jsOfExpr(http.timeout, ctx)}; }`);
  if (http.credentials)
    fields.push(`get credentials() { return ${jsOfExpr(http.credentials, ctx)}; }`);
  const renewing = renewingHandlers(http, gen);
  const naming = ({ status, named }: StatusHandler) => `${status}: ${JSON.stringify(named.name)}`;
  for (const handler of statusHandlersOf(http)) {
    if (!renewing.some(({ status }) => status === handler.status))
      fields.push(`on${naming(handler)}`);
  }
  if (renewing.length > 0) {
    fields.push(`renewal: httpRenewal({ ${renewing.map(naming).join(", ")} })`);
  }
  return `const _http = { ${fields.join(", ")} };`;
}

// ----- app.indexed-db -----

export function indexedDbConfigJs(idb: AppDef["indexedDb"]): string {
  if (!idb) return "const _idb = undefined;";
  return `const _idb = ${JSON.stringify({ name: idb.name, version: idb.version, stores: idb.stores })};`;
}

// ----- app.meta / app.analytics -----

export function appMetaJson(meta: NonNullable<AppDef["meta"]>): Record<string, string> {
  const out: Record<string, string> = {};
  if (meta.title !== undefined) out.title = meta.title;
  if (meta.description !== undefined) out.description = meta.description;
  if (meta.ogImage !== undefined) out.ogImage = meta.ogImage;
  if (meta.favicon !== undefined) out.favicon = meta.favicon;
  if (meta.lang !== undefined) out.lang = meta.lang;
  if (meta.dir !== undefined) out.dir = meta.dir;
  return out;
}

export function appAnalyticsJson(
  analytics: NonNullable<AppDef["analytics"]>,
): Record<string, string> {
  const out: Record<string, string> = { provider: analytics.provider };
  if (analytics.appId !== undefined) out.appId = analytics.appId;
  return out;
}

export function emitFromInitExpr(e: Expr, gen: GenCtx): string {
  if (e.kind !== "Call") {
    throw new Error(`app.init entry is not an effect call (${e.kind})`);
  }
  const ctx: EvalCtx = { ...makeEvalCtx(gen, new Set()), beforeStart: true };
  const effect = JSON.stringify(e.callee);
  const args = e.args.map((a) => effectArgJs(e.callee, a, ctx)).join(", ");
  // Arguments that can throw are computed where their throw is kept for the mount to report.
  return e.args.every(cannotThrow)
    ? `{ effect: ${effect}, args: [${args}] }`
    : `_s.initEmit(${effect}, () => [${args}])`;
}
