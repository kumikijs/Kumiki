import type { TypeEnv } from "../assignable.ts";
import type { EffectDef, PolicyExpr, RetryExpr } from "../ast.ts";
import {
  declaresNoInput,
  failsWithHttpError,
  failsWithText,
  STORAGE_READ_FIELDS,
} from "../capabilities.ts";
import { bindRef, type GenCtx, makeEvalCtx } from "./context.ts";
import { jsOfExpr, policyKeyOfJs } from "./expr.ts";

export type StorageHandler =
  | "storageRead"
  | "storageWrite"
  | "storageClear"
  | "sessionRead"
  | "sessionWrite"
  | "sessionClear";

export function storageHandlerOf(eff: EffectDef, env: TypeEnv): StorageHandler | null {
  const backend =
    eff.cap === "storage.read" || eff.cap === "storage.write"
      ? "storage"
      : eff.cap === "session.read" || eff.cap === "session.write"
        ? "session"
        : null;
  if (!backend) return null;
  if (eff.cap.endsWith(".read")) return `${backend}Read`;
  const clears = !eff.mapRequest && declaresNoInput(eff.inType, env);
  return clears ? `${backend}Clear` : `${backend}Write`;
}

export function builtinEffectCall(eff: EffectDef, reqVar: string, env: TypeEnv): string | null {
  const storage = storageHandlerOf(eff, env);
  if (storage?.endsWith("Read")) {
    const fields = STORAGE_READ_FIELDS.map(({ name }) => `${name}: ${reqVar}.${name}`);
    return `${storage}(${eff.mapRequest ? `{ ${fields.join(", ")} }` : reqVar})`;
  }
  if (storage?.endsWith("Clear")) return `${storage}()`;
  if (storage) return `${storage}(${reqVar})`;
  if (eff.cap === "indexed.read") return `indexedRead(${reqVar}, _idb)`;
  if (eff.cap === "indexed.write") return `indexedWrite(${reqVar}, _idb)`;
  if (eff.cap === "indexed.delete") return `indexedDelete(${reqVar}, _idb)`;
  if (eff.cap === "http.cancel") {
    return `{ kind: "ok", value: null }`;
  }
  if (eff.cap.startsWith("http.")) {
    const method = eff.cap.slice("http.".length).toUpperCase();
    return `httpFetch(${JSON.stringify(method)}, ${reqVar}, _http, _signal)`;
  }
  if (eff.cap === "clipboard.write") return `clipboardWrite(${reqVar})`;
  if (eff.cap === "geo.read") return `geoRead(${reqVar}, _signal)`;
  return null;
}

/** What an effect with no `map-request` is invoked with. */
const INPUT = "_input";

/** The err of a call on a capability nobody answers; `reported` where `check` warned of it. */
function noProviderErr(cap: string, reported: boolean): string {
  const message = JSON.stringify(`Capability ${cap} has no provider`);
  const flags = reported ? "final: true, noProvider: true" : "final: true";
  return `{ kind: "err", value: { message: ${message} }, ${flags} }`;
}

/** `unprovided` says that nothing is known to answer the effect's capability. */
export function genEffect(eff: EffectDef, gen: GenCtx, unprovided: boolean): string {
  const capJs = JSON.stringify(eff.cap);
  const mapped = eff.mapRequest ? makeEvalCtx(gen, ["$1"]) : null;
  const request =
    mapped && eff.mapRequest
      ? jsOfExpr(eff.mapRequest, mapped)
      : eff.sentAs
        ? gen.encoders.sentJs(INPUT, eff.sentAs)
        : INPUT;
  const reqVar = request === INPUT ? INPUT : "_req";
  const fallback = builtinEffectCall(eff, reqVar, gen) ?? noProviderErr(eff.cap, unprovided);
  const head = reqVar === "_req" ? `const _req = ${request}; ` : "";
  const params = `${mapped ? bindRef(mapped, "$1") : INPUT}, _caps, _signal`;
  const lookup = `const _provider = _caps.provider(${capJs});`;
  const call = `_provider(${reqVar}, _caps, _signal)`;
  // An answer that is no `{kind, value}` is handed on as it came: the runtime reads it into the
  // same err for every capability.
  const body = failsWithText(eff.cap)
    ? `try { ${head}${lookup} const _r = await (_provider ? ${call} : ${fallback}); return _r?.kind === "err" ? { kind: "err", value: _errText(_r.value) } : _r; } catch (_thrown) { return { kind: "err", value: _errText(_thrown), final: true }; }`
    : `${head}${lookup} if (_provider) return ${call}; return ${fallback};`;
  const invokeBody = `async (${params}) => { ${body} }`;
  const errText = failsWithText(eff.cap) ? "\n    errText: _errText," : "";
  const httpError = failsWithHttpError(eff.outType, gen) ? "\n    httpError: true," : "";

  return `{
    name: ${JSON.stringify(eff.name)},
    cap: ${JSON.stringify(eff.cap)},
    policy: ${policyJs(gen, eff.policy)},
    retry: ${retryJs(eff.retry)},
    invoke: ${invokeBody},${errText}${httpError}
  }`;
}

export function retryJs(r?: RetryExpr): string {
  if (!r || r.kind === "RetryNone") return "undefined";
  if (r.kind === "RetryLinear") return `{ kind: "linear", n: ${r.n}, ms: ${r.ms} }`;
  return `{ kind: "exponential", n: ${r.n}, ms: ${r.ms}, factor: ${r.factor} }`;
}

export function policyJs(gen: GenCtx, p?: PolicyExpr): string {
  if (!p) return "undefined";
  switch (p.kind) {
    case "PolLatest":
      return `{ kind: "latest" }`;
    case "PolLatestKey":
      return `{ kind: "latest-per-key", keyOf: ${policyKeyOfJs(p.key, gen)} }`;
    case "PolQueue":
      return `{ kind: "queue" }`;
    case "PolDebounce":
      return `{ kind: "debounce", ms: ${p.ms} }`;
    case "PolThrottle":
      return `{ kind: "throttle", ms: ${p.ms} }`;
    case "PolSkipWhileRunning":
      return `{ kind: "skip-while-running" }`;
    case "PolShare": {
      const keyOf = p.key ? policyKeyOfJs(p.key, gen) : "_s.entryKey";
      return `{ kind: "share", keyOf: ${keyOf}, freshMs: ${p.freshMs} }`;
    }
    case "PolOnce":
      return `{ kind: "once" }`;
  }
}

export const TEXT_FAILURE_HELPER = `function _errText(v) {
  try {
    if (typeof v === "string") return v;
    if (v instanceof Error) return String(v);
    if (typeof v?.message === "string") return v.message;
    return JSON.stringify(v) ?? String(v);
  } catch {
    return "the effect failed with a value that cannot be shown as Text";
  }
}`;
