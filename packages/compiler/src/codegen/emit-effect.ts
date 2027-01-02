import { declaredAnswer, isStream } from "../answers.ts";
import { type TypeEnv, unaliasType } from "../assignable.ts";
import type { EffectDef, PolicyExpr, RetryExpr, TypeExpr } from "../ast.ts";
import type { Handler } from "../builtins.ts";
import {
  declaresNoInput,
  failsWithHttpError,
  failsWithSocketError,
  failsWithText,
  onlyHostAnswers,
  STORAGE_READ_FIELDS,
  sendsHttpRequest,
} from "../capabilities.ts";
import { bindRef, type EvalCtx, type GenCtx, makeEvalCtx } from "./context.ts";
import type { Decoders } from "./decoders.ts";
import { jsOfExpr, policyKeyOfJs } from "./expr.ts";

/** The handler that answers `eff` unless a provider does; `null` where none does. */
export function handlerOf(eff: EffectDef, env: TypeEnv): Handler | null {
  const clears = !eff.mapRequest && declaresNoInput(eff.inType, env);
  switch (eff.cap) {
    case "storage.read":
      return "storageRead";
    case "storage.write":
      return clears ? "storageClear" : "storageWrite";
    case "storage.watch":
      return "storageWatch";
    case "session.read":
      return "sessionRead";
    case "session.write":
      return clears ? "sessionClear" : "sessionWrite";
    case "indexed.read":
      return "indexedRead";
    case "indexed.write":
      return "indexedWrite";
    case "indexed.delete":
      return "indexedDelete";
    case "clipboard.write":
      return "clipboardWrite";
    case "geo.read":
      return "geoRead";
    case "file.save":
      return "fileSave";
    case "socket.connect":
      return "socketConnect";
    case "socket.send":
      return "socketSend";
    default:
      if (!sendsHttpRequest(eff.cap)) return null;
      return isStream(eff, env) ? "httpStream" : "httpFetch";
  }
}

/** What `handler` is called with, where `request` is the request as JavaScript. */
function handlerArguments(handler: Handler, eff: EffectDef, request: string): string[] {
  const method = (): string => JSON.stringify(eff.cap.slice("http.".length).toUpperCase());
  switch (handler) {
    case "storageClear":
    case "sessionClear":
      return [];
    case "storageRead":
    case "sessionRead": {
      const fields = STORAGE_READ_FIELDS.map(({ name }) => `${name}: ${request}.${name}`);
      return [eff.mapRequest ? `{ ${fields.join(", ")} }` : request];
    }
    case "storageWrite":
    case "sessionWrite":
    case "clipboardWrite":
    case "fileSave":
      return [request];
    case "storageWatch":
      return [request, "_signal", "_item"];
    case "indexedRead":
    case "indexedWrite":
    case "indexedDelete":
      return [request, "_idb"];
    case "geoRead":
      return [request, "_signal"];
    case "httpFetch":
      return [method(), request, "_http", "_signal"];
    case "httpStream":
      return [method(), request, "_http", "_signal", "_item"];
    case "socketConnect":
      return [request, "_http", "_caps", "_signal", "_item"];
    case "socketSend":
      return [request, "_http", "_caps", "_signal"];
  }
}

function builtinEffectCall(eff: EffectDef, request: string, env: TypeEnv): string | null {
  if (eff.cap === "http.cancel") return `{ kind: "ok", value: null }`;
  const handler = handlerOf(eff, env);
  return handler && `${handler}(${handlerArguments(handler, eff, request).join(", ")})`;
}

/** The function that reads any value an effect on `cap` fails with as what its `out=` declares. */
function errReader(cap: string): string | undefined {
  if (failsWithText(cap)) return "_errText";
  return failsWithSocketError(cap) ? "socketError" : undefined;
}

/** What an effect with no `map-request` is invoked with. */
const INPUT = "_input";

/** The err of a call on a capability nobody answers; `reported` where `check` warned of it. */
function noProviderErr(cap: string, reported: boolean): string {
  const message = JSON.stringify(`Capability ${cap} has no provider`);
  const flags = reported ? "final: true, noProvider: true" : "final: true";
  return `{ kind: "err", value: { message: ${message} }, ${flags} }`;
}

/** Whether `eff` has an answer to read, which only a host's provider gives. */
export const answersByHost = (eff: EffectDef, gen: GenCtx): boolean =>
  onlyHostAnswers(eff.cap) && declaredAnswer(eff.outType, gen) !== undefined;

/** What reads the answers of a host's provider for `eff` as its `out=` declares them. */
function holdsJs(eff: EffectDef, gen: GenCtx): string {
  const answer = answersByHost(eff, gen) && declaredAnswer(eff.outType, gen);
  if (!answer) return "";
  const readBy = (t: TypeExpr | undefined): string => {
    const base = t && unaliasType(t, gen);
    // No program reads a `Unit`, so what a provider answers in its place is of no account.
    if (base?.kind === "TypePrim" && base.name === "Unit") return UNIT_READER;
    return (t && gen.decoders.decoderOf(t)) ?? "undefined";
  };
  const args = [eff.name, eff.cap].map((text) => JSON.stringify(text));
  return `\n    holds: holdAnswer(${[...args, readBy(answer.gives), readBy(answer.fails)].join(", ")}),`;
}

const UNIT_READER = '() => ({ kind: "ok", value: null })';

/** The readers of what a scenario scripts for `eff`, by what its `out=` declares. */
function scriptedJs(eff: EffectDef, gen: GenCtx, decoders: Decoders): string {
  const answer = declaredAnswer(eff.outType, gen);
  const gives = answer && decoders.decoderOf(answer.gives);
  const fails = answer?.fails && decoders.decoderOf(answer.fails);
  const readers = [...(gives ? [`gives: ${gives}`] : []), ...(fails ? [`fails: ${fails}`] : [])];
  return readers.length === 0 ? "" : `\n    scripted: { ${readers.join(", ")} },`;
}

/**
 * `unprovided` says that nothing is known to answer the effect's capability, and `scripted` reads
 * what a scenario scripts for it.
 */
export function genEffect(
  eff: EffectDef,
  gen: GenCtx,
  unprovided: boolean,
  scripted?: Decoders,
): string {
  const capJs = JSON.stringify(eff.cap);
  const mapped: EvalCtx | null = eff.mapRequest
    ? { ...makeEvalCtx(gen, ["$1"]), ofRequest: true }
    : null;
  const request =
    mapped && eff.mapRequest
      ? jsOfExpr(eff.mapRequest, mapped)
      : eff.sentAs
        ? gen.encoders.sentJs(INPUT, eff.sentAs)
        : INPUT;
  const reqVar = request === INPUT ? INPUT : "_req";
  const fallback = builtinEffectCall(eff, reqVar, gen) ?? noProviderErr(eff.cap, unprovided);
  const head = reqVar === "_req" ? `const _req = ${request}; ` : "";
  const params = `${mapped ? bindRef(mapped, "$1") : INPUT}, _caps, _signal, _item`;
  const lookup = `const _provider = _caps.provider(${capJs});`;
  const call = `_provider(${reqVar}, _caps, _signal, _item)`;
  const errOf = errReader(eff.cap);
  // An answer that is no `{kind, value}` is handed on as it came: the runtime reads it into the
  // same err for every capability.
  const body = errOf
    ? `try { ${head}${lookup} const _r = await (_provider ? ${call} : ${fallback}); return _r?.kind === "err" ? { ..._r, value: ${errOf}(_r.value) } : _r; } catch (_thrown) { return { kind: "err", value: ${errOf}(_thrown), final: true }; }`
    : `${head}${lookup} if (_provider) return ${call}; return ${fallback};`;
  const invokeBody = `async (${params}) => { ${body} }`;
  const readsErr = errOf ? `\n    errOf: ${errOf},` : "";
  const streams = isStream(eff, gen) ? "\n    stream: true," : "";
  const httpError = failsWithHttpError(eff.outType, gen) ? "\n    httpError: true," : "";
  const readsScripts = scripted ? scriptedJs(eff, gen, scripted) : "";

  return `{
    name: ${JSON.stringify(eff.name)},
    cap: ${JSON.stringify(eff.cap)},
    policy: ${policyJs(gen, eff.policy)},
    retry: ${retryJs(eff.retry)},
    invoke: ${invokeBody},${holdsJs(eff, gen)}${readsErr}${streams}${httpError}${readsScripts}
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
