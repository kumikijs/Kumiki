import { assignable, typeToString } from "../assignable.ts";
import type { AppDef, Expr, Pos, ReducerDef, Statement, TypeExpr } from "../ast.ts";
import {
  type CapabilityLookup,
  declaresNoInput,
  failsWithHttpError,
  type RegisteredCapabilities,
  registeredNames,
  STANDARD_CAPABILITIES,
} from "../capabilities.ts";
import { didYouMean } from "../other-names.ts";
import { RESERVED_BIND_NAMES } from "../reserved-binds.ts";
import { refType, TEXT_MAP } from "../stdlib-types.ts";
import { MAX_TIMER_MS } from "../timer-limit.ts";
import { checkAgainst, checkEmitTarget, effectInput, type LiteralDomain } from "./against.ts";
import { type Ctx, type KumikiError, pureScope, type SymbolTable } from "./context.ts";
import { effectBindTypes } from "./effect.ts";
import { checkEffectArgs, checkExpr, fits, pushMismatch } from "./expr.ts";
import { walkStatements } from "./expr-walk.ts";
import { declareFolds } from "./fold-place.ts";
import { prim } from "./infer.ts";
import { nestedScopes } from "./nested-scopes.ts";
import { unfilledBinds } from "./payload-binds.ts";
import { eventPayloadType } from "./reducer.ts";
import {
  notFoundEntry,
  type RouteChainResolver,
  routeInAppInitMessage,
  routeReachedThroughCalls,
} from "./route-chain.ts";
import { checkRedirects, checkRouteTargetArity } from "./tile.ts";
import { undefinedTile } from "./undefined-name.ts";

export function checkApp(
  app: AppDef,
  sym: SymbolTable,
  errors: KumikiError[],
  registered: RegisteredCapabilities,
  routeChain: RouteChainResolver,
): void {
  checkCapabilities(app, registered, errors);
  for (const r of app.routes) {
    if (r.tile.startsWith(">>")) continue; // redirect
    if (!sym.tiles.has(r.tile)) {
      const message = `Route "${r.path}" targets undefined tile "${r.tile}"`;
      errors.push(undefinedTile(r.tile, r.tilePos ?? app.pos, sym, "defined", message));
    }
    checkRouteTargetArity(r, `Route "${r.path}"`, sym, errors);
  }
  checkRedirects(app.routes, sym, errors);
  for (const r of app.routes) {
    if (r.path === "/404" || r.path.split("/").filter(Boolean).join("/") !== "404") continue;
    errors.push({
      code: "E0001",
      kind: "404-spelling",
      message:
        `Route "${r.path}" is not the page for the paths no route matches, which only an entry ` +
        `written "/404" is — write "/404"`,
      pos: r.pathPos,
    });
  }
  const notFound = notFoundEntry(app.routes);
  if (notFound?.tile.startsWith(">>")) {
    errors.push({
      code: "E0001",
      kind: "404-is-redirect",
      message:
        `Route "/404" is a redirect, but "/404" is the fallback for paths no route matches ` +
        `and has to render a tile — write "/404" -> <Tile>`,
      pos: notFound.pathPos,
    });
  } else if (app.routes.every((r) => r.tile.startsWith(">>"))) {
    errors.push({
      code: "E0001",
      kind: "no-route",
      message:
        `app.routes renders no tile, so every path would show the built-in "Not found" page — ` +
        `write "/" -> <Tile>`,
      pos: app.pos,
    });
  }
  const initCtx: Ctx = {
    kind: "app-init",
    localBinds: new Set(),
    localTypes: new Map(),
    localBinders: new Map(),
    capsAvailable: new Set(app.caps),
    endedScopes: new Map(),
    nestedScopes: nestedScopes(...app.init),
    rootsShareNoExpression: true,
  };
  for (const e of app.init) {
    if (e.kind !== "Call") {
      errors.push(notAnEffectCall(e, sym));
      continue;
    }
    checkEmitTarget(e.callee, e.args, sym, errors, initCtx, e.pos);
    checkEffectArgs(e.callee, e.args, sym, errors, initCtx);
    for (const a of e.args) {
      for (const hop of routeReachedThroughCalls(a, sym, routeChain)) {
        errors.push({
          code: "E0120",
          kind: "route-in-app-init",
          message: routeInAppInitMessage(hop.name, hop.chain),
          pos: hop.pos,
        });
      }
    }
  }
  checkAppHttp(app, sym, errors);
  checkAppTheme(app, sym, errors);
}

/** E0104 for an entry of `app.init` that calls no effect, or names one without its call. */
function notAnEffectCall(entry: Expr, sym: SymbolTable): KumikiError {
  const error = {
    code: "E0104",
    kind: "init-not-effect-call",
    message: "app.init entries must be effect calls",
    pos: entry.pos,
  };
  const bare = entry.kind === "Ref" || (entry.kind === "Variant" && entry.payload.length === 0);
  const input = bare ? effectInput(entry.name, sym) : undefined;
  if (!bare || input === undefined) return error;
  const noInput = declaresNoInput(input.inType, sym);
  const call = noInput ? `${entry.name}()` : `${entry.name}(…)`;
  const meant = noInput ? { names: [call] } : { names: [], write: call };
  return {
    ...error,
    message: error.message + didYouMean(meant),
    ...(noInput ? { didYouMean: [call] } : {}),
  };
}

function checkAppHttp(app: AppDef, sym: SymbolTable, errors: KumikiError[]): void {
  const http = app.http;
  if (!http) return;
  const statuses = [
    [http.on401, "401"],
    [http.on403, "403"],
    [http.on5xx, "5xx"],
  ] as const;
  for (const [handler, status] of statuses) {
    if (handler === undefined) continue;
    const reducer = sym.reducers.get(handler.name);
    if (reducer === undefined) {
      errors.push({
        code: "E0102",
        kind: "undef-reducer",
        message: `Reference to undefined reducer "${handler.name}"`,
        pos: handler.pos,
      });
      continue;
    }
    const read = unhandedRead(reducer, handler.pos, sym, errors);
    if (read === null) continue;
    const passed = read.input
      ? `the input of the effect that failed, and effect "${read.input.effect}" takes ${typeToString(read.input.type)}`
      : `the HttpError a ${status} response fails with`;
    const call = `on-${status} calls reducer "${reducer.name}" with ${passed}`;
    const remedy = `name a reducer that does not read ${read.name}, such as one on=app.http-${status}`;
    const expected = read.input ? typeToString(read.input.type) : "HttpError";
    const got = read.typed ? typeToString(read.typed.type) : read.name;
    const reads = read.typed
      ? `its trigger ${read.typed.trigger} types ${read.name} as ${got}`
      : `its body reads ${read.name}, which that call does not fill`;
    pushMismatch(
      errors,
      "E0201",
      `Expected ${expected} but got ${got}: ${call}, but ${reads} — ${remedy}`,
      handler.pos,
    );
  }
  const fields = [http.baseUrl, http.headers, http.timeout, http.credentials];
  const fieldCtx: Ctx = { ...pureScope([], ...fields), rootsShareNoExpression: true };
  if (http.headers !== undefined) declareFolds(http.headers, TEXT_MAP, sym);
  for (const e of fields) {
    if (e !== undefined) checkExpr(e, sym, errors, fieldCtx);
  }
  if (http.baseUrl !== undefined)
    checkAgainst(http.baseUrl, prim("Text", http.baseUrl.pos), sym, errors, fieldCtx);
  if (http.headers !== undefined) checkAgainst(http.headers, TEXT_MAP, sym, errors, fieldCtx);
  if (http.timeout !== undefined) {
    const int = prim("Int", http.timeout.pos);
    checkAgainst(http.timeout, int, sym, errors, fieldCtx, { domain: timerMs });
  }
  if (http.credentials !== undefined) {
    const text = prim("Text", http.credentials.pos);
    checkAgainst(http.credentials, text, sym, errors, fieldCtx, { domain: fetchMode });
  }
}

type UnhandedRead = {
  readonly name: string;
  readonly typed?: { readonly trigger: string; readonly type: TypeExpr };
  /** The effect whose failure hands `name`, the second bind, an input of another type. */
  readonly input?: { readonly effect: string; readonly type: TypeExpr };
};

// A status handler is called with the HttpError as `$1` and the input of the effect that failed as
// `$2`, and nothing else. An effect trigger hands its reducer those two only through a named bind,
// and any reducer reads `$event`, `$el` and `$route` off the call, which fills none of them.
function unhandedRead(
  reducer: ReducerDef,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): UnhandedRead | null {
  const on = reducer.on;
  const bound = on.kind === "EffectEvent" ? boundPayload(on, pos, sym, errors) : null;
  if (bound) return bound;
  const name = firstReservedRead(reducer.do, unfilledBinds(reducer, sym));
  if (name === undefined) return null;
  if (on.kind !== "LifecycleEvent") return { name };
  const type = reservedBindType(on, name);
  return type ? { name, typed: { trigger: on.name, type } } : { name };
}

function boundPayload(
  on: ReducerDef["on"] & { kind: "EffectEvent" },
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): UnhandedRead | null {
  const trigger = `${on.effect}.${on.outcome}`;
  const types = effectBindTypes(on, sym);
  const [answer, input] = on.binds.map(({ name }, i) => {
    const type = types[i];
    return name === "_" || !type ? null : { name, typed: { trigger, type } };
  });
  if (answer && !assignable(refType("HttpError"), answer.typed.type, sym)) return answer;
  if (!input) return null;
  const other = [...sym.effects.values()].find(
    (eff) =>
      failsWithHttpError(eff.outType, sym) && !fits(eff.inType, input.typed.type, pos, sym, errors),
  );
  return other ? { ...input, input: { effect: other.name, type: other.inType } } : null;
}

function reservedBindType(
  on: ReducerDef["on"] & { kind: "LifecycleEvent" },
  name: string,
): TypeExpr | null {
  if (name === "$event") return eventPayloadType(on);
  if (name === "$route" && on.routePattern) return refType("Route");
  return null;
}

/**
 * The first of `$event`, `$el` and `$route` that `body` reads, leaving out one it declares itself
 * and one of `reported`, whose reads are reported in the reducer.
 */
function firstReservedRead(
  body: Statement[],
  reported: ReadonlyMap<string, unknown>,
): string | undefined {
  const own = new Set([...nestedScopes(body).keys(), ...reported.keys()]);
  for (const s of body) if (s.kind === "LetStmt") own.add(s.name);
  let first: string | undefined;
  walkStatements(body, (e) => {
    if (first !== undefined || e.kind !== "Ref" || own.has(e.name)) return;
    if (RESERVED_BIND_NAMES.has(e.name)) first = e.name;
  });
  return first;
}

/** The runtime arms each request's abort with the timeout, so a delay the timer cannot hold fires it at once. */
const timerMs: LiteralDomain = {
  number: ({ value, raw }) =>
    value > 0 && value <= MAX_TIMER_MS
      ? null
      : `timeout ${raw} is not a number of milliseconds from 1 to ${MAX_TIMER_MS}; every request is aborted before it can answer`,
};

/** The `RequestCredentials` modes of the Fetch standard. */
const HTTP_CREDENTIALS = ["omit", "same-origin", "include"];

const fetchMode: LiteralDomain = {
  text: (mode) =>
    HTTP_CREDENTIALS.includes(mode)
      ? null
      : `credentials "${mode}" is not one of ${HTTP_CREDENTIALS.join(" / ")}; a browser refuses the request`,
};

function checkAppTheme(app: AppDef, sym: SymbolTable, errors: KumikiError[]): void {
  const theme = app.theme;
  if (theme === undefined || sym.themes.has(theme.name) || sym.slots.has(theme.name)) return;
  errors.push({
    code: "E0118",
    kind: "undef-theme",
    message: `Reference to undefined theme "${theme.name}"`,
    pos: theme.pos,
  });
}

function checkCapabilities(
  app: AppDef,
  registered: RegisteredCapabilities,
  errors: KumikiError[],
): void {
  const lookup = "searched" in registered ? registered : undefined;
  const names = registeredNames(registered);
  const custom = app.caps.filter((cap) => !STANDARD_CAPABILITIES.has(cap));
  for (const cap of custom) {
    if (names.has(cap)) continue;
    errors.push({
      code: "E0302",
      kind: "unknown-capability",
      message:
        `Unknown capability "${cap}" in app.caps — use a standard capability or register it in kumiki.caps.json` +
        (lookup === undefined ? "" : ` (${describeSearch(lookup)})`),
      pos: app.pos,
    });
  }
  const accepted = [...new Set(app.caps)].filter((cap) => names.has(cap));
  if (lookup?.manifestPath && lookup.outsideProject && accepted.length > 0) {
    errors.push({
      code: "W0225",
      kind: "manifest-outside-project",
      message:
        `app.caps takes ${accepted.map((cap) => `"${cap}"`).join(", ")} from ${lookup.manifestPath}, which belongs to no project: ` +
        "there is no package.json beside it or above it — add one beside it if the manifest is this program's, or write the program's own manifest beside the .kumiki file",
      pos: app.pos,
      severity: "warning",
    });
  }
}

function describeSearch(lookup: CapabilityLookup): string {
  return lookup.manifestPath === null
    ? `no kumiki.caps.json found; searched: ${lookup.searched.join(", ")}`
    : `registered capabilities come from ${lookup.manifestPath}`;
}
