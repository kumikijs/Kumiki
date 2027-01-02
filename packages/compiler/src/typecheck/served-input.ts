import { isStream } from "../answers.ts";
import { unaliasType } from "../assignable.ts";
import type { EffectDef, Expr, Pattern, ReducerDef, Statement, TypeExpr } from "../ast.ts";
import { policyKey } from "../ast.ts";
import {
  declaresNoInput,
  failsWithHttpError,
  leftToThePage,
  onlyPageAnswers,
} from "../capabilities.ts";
import { statusHandlersOf } from "../status-handlers.ts";
import { fragmentArgument } from "../stdlib-members.ts";
import { takesVolatile } from "../takes-volatile.ts";
import type { KumikiError, SymbolTable } from "./context.ts";
import { childExprs, emittedEffects, nestedBodies, ownExprs } from "./expr-walk.ts";
import { patternBinds } from "./nested-scopes.ts";

/** The fields that lead from a value to a part of it: none to the value itself. */
type Path = readonly string[];

const INPUT = "$1";

/** What a fragment calls the values it is handed. */
const POSITIONALS: ReadonlySet<string> = new Set(["$1", "$2"]);

/** W0231 for each effect a server render leaves to the page with a part of its input nothing reads. */
export function unreadServedInputs(sym: SymbolTable): KumikiError[] {
  return effectsServed(sym).flatMap((eff) => {
    // With no `map-request` the input is the request, and all of it is what the effect is asked.
    if (eff.mapRequest === undefined || declaresNoInput(eff.inType, sym)) return [];
    const unread = partsUnread(eff.inType, INPUT, inputReads(eff, sym), sym);
    return unread.length === 0 ? [] : [unreadInput(eff, unread)];
  });
}

function unreadInput(eff: EffectDef, unread: readonly string[]): KumikiError {
  const wayOut = unread.includes(INPUT)
    ? "Declare in=Unit, and emit it with none"
    : `Leave ${unread.length === 1 ? "it" : "them"} out of in=, and emit it with only what is read`;
  return {
    code: "W0231",
    kind: "unread-input-served",
    severity: "warning",
    message:
      `A server render leaves effect "${eff.name}" to the page, and sends it there with its whole ` +
      `input, where a visitor can read it, and nothing reads ${unread.join(", ")}. ${wayOut}`,
    pos: eff.inType.pos,
  };
}

/** The effects a server render emits, from `app.init` and `route.enter` on, and may not run. */
function effectsServed(sym: SymbolTable): EffectDef[] {
  const left: EffectDef[] = [];
  const emitted = new Set(sym.app?.init.flatMap((e) => (e.kind === "Call" ? [e.callee] : [])));
  for (const { on, do: body } of sym.reducers.values()) {
    if (on.kind !== "LifecycleEvent" || on.routePattern?.event !== "route.enter") continue;
    for (const name of emittedEffects(body)) emitted.add(name);
  }
  // The loop goes on to the names added to the set while it runs.
  for (const name of emitted) {
    const eff = sym.effects.get(name);
    if (eff === undefined) continue;
    // A render does not wait for the end of a stream.
    const streams = isStream(eff, sym);
    const answersAway = streams || answersToVolatile(eff, sym);
    if (answersAway || leftToThePage(eff.cap)) left.push(eff);
    if (answersAway || onlyPageAnswers(eff.cap)) continue;
    for (const r of reducersOfResult(eff, sym)) {
      for (const next of emittedEffects(r.do)) emitted.add(next);
    }
  }
  return left;
}

/** Whether a reducer puts what `eff` answers in a `volatile` slot, which the page is not sent. */
const answersToVolatile = (eff: EffectDef, sym: SymbolTable): boolean =>
  [...sym.reducers.values()].some(
    (r) =>
      r.on.kind === "EffectEvent" &&
      r.on.effect === eff.name &&
      r.on.outcome === "ok" &&
      takesVolatile(r, (slot) => sym.slots.get(slot)?.modifier === "volatile"),
  );

/** The reducers a result of `eff` can run: its own, and those `app.http` names for a status. */
function reducersOfResult(eff: EffectDef, sym: SymbolTable): ReducerDef[] {
  const forStatus = failsWithHttpError(eff.outType, sym) ? statusHandlersOf(sym.app?.http) : [];
  return [...sym.reducers.values()].filter(
    (r) =>
      (r.on.kind === "EffectEvent" && r.on.effect === eff.name) ||
      forStatus.some(({ named }) => named.name === r.name),
  );
}

/** Every part of the input of `eff` that its own clauses and the reducers of its result read. */
function inputReads(eff: EffectDef, sym: SymbolTable): Path[] {
  const key = policyKey(eff.policy);
  const own = [eff.mapRequest, key].flatMap((e) => (e ? readsIn(e, INPUT) : []));
  const later = reducersOfResult(eff, sym).flatMap((r) => {
    const input = r.on.kind === "EffectEvent" ? r.on.binds[1]?.name : undefined;
    return input === undefined ? [] : readsInBody(r.do, input);
  });
  return [...own, ...later];
}

/** The parts of what `name` stands for around `e` that `e` reads. */
function readsIn(e: Expr, name: string): Path[] {
  const path = pathFrom(e, name);
  if (path !== null) return [path];
  return childExprs(e).flatMap((child) => (rebinds(e, child, name) ? [] : readsIn(child, name)));
}

/** Whether `name` is another value in `child`, a part of `e`, than it is around `e`. */
function rebinds(e: Expr, child: Expr, name: string): boolean {
  switch (e.kind) {
    case "LetIn":
      return child === e.body && e.name === name;
    case "MatchExpr":
      return e.arms.some((arm) => arm.body === child && binds(arm.pattern, name));
    case "MethodCall":
      // A fragment hides the `$2` around it also where it is handed one value alone.
      return POSITIONALS.has(name) && child === e.args[fragmentArgument(e.method)?.index ?? -1];
    default:
      return false;
  }
}

/** The parts of what `name` stands for where `stmts` begin that they read. */
function readsInBody(stmts: readonly Statement[], name: string): Path[] {
  const [s, ...rest] = stmts;
  if (s === undefined) return [];
  const own = ownExprs(s).flatMap((e) => readsIn(e, name));
  const nested = nestedBodies(s).filter((body) => !rebindsBody(s, body, name));
  const after = s.kind === "LetStmt" && s.name === name ? [] : rest;
  return [...own, ...[...nested, after].flatMap((body) => readsInBody(body, name))];
}

function rebindsBody(s: Statement, body: readonly Statement[], name: string): boolean {
  if (s.kind === "ForStmt") return s.bind === name;
  return s.kind === "MatchStmt" && s.arms.some((a) => a.body === body && binds(a.pattern, name));
}

const binds = (pattern: Pattern, name: string): boolean =>
  patternBinds(pattern).some((bind) => bind.name === name);

/** The way from `name` to the part of it `e` is, or `null` where `e` is none. */
function pathFrom(e: Expr, name: string): Path | null {
  if (e.kind === "Ref") return e.name === name ? [] : null;
  if (e.kind !== "FieldAccess") return null;
  const base = pathFrom(e.base, name);
  return base && [...base, e.field];
}

/** The parts of a value of `type`, itself at `at`, that none of `reads` reads, the widest each. */
function partsUnread(
  type: TypeExpr,
  at: string,
  reads: readonly Path[],
  sym: SymbolTable,
): string[] {
  if (reads.length === 0) return [at];
  const read = unaliasType(type, sym);
  const fields = read?.kind === "TypeRecord" ? read.fields : [];
  // A read that goes on by a member and not a field, such as `.copy`, takes the value whole.
  if (!reads.every(([step]) => fields.some((f) => f.name === step))) return [];
  return fields.flatMap((f) =>
    partsUnread(
      f.type,
      `${at}.${f.name}`,
      reads.filter(([step]) => step === f.name).map(([, ...rest]) => rest),
      sym,
    ),
  );
}
