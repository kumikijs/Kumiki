import { unaliasType } from "../assignable.ts";
import type { EffectDef, Expr, ReducerDef, TypeExpr } from "../ast.ts";
import { declaresNoInput, failsWithHttpError, onlyPageAnswers } from "../capabilities.ts";
import { fragmentArgument } from "../stdlib-members.ts";
import type { KumikiError, SymbolTable } from "./context.ts";
import { emittedEffects, walkExpr, walkStatements } from "./expr-walk.ts";

/** The fields that lead from a value to a part of it: none to the value itself. */
type Path = readonly string[];

const INPUT = "$1";

/** W0231 for each effect a server render leaves to the page with a part of its input nothing reads. */
export function unreadServedInputs(sym: SymbolTable): KumikiError[] {
  return leftToThePage(sym).flatMap((eff) => {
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
      `Effect "${eff.name}" runs only in the page, so a server render sends the page its whole ` +
      `input, where a visitor can read it, and nothing reads ${unread.join(", ")}. ${wayOut}`,
    pos: eff.inType.pos,
  };
}

/** The effects a server render emits, from `app.init` on, and does not run. */
function leftToThePage(sym: SymbolTable): EffectDef[] {
  const left: EffectDef[] = [];
  const emitted = new Set(sym.app?.init.flatMap((e) => (e.kind === "Call" ? [e.callee] : [])));
  // The loop goes on to the names added to the set while it runs.
  for (const name of emitted) {
    const eff = sym.effects.get(name);
    if (eff === undefined) continue;
    if (onlyPageAnswers(eff.cap)) {
      left.push(eff);
      continue;
    }
    for (const r of reducersOfResult(eff, sym)) {
      for (const next of emittedEffects(r.do)) emitted.add(next);
    }
  }
  return left;
}

/** The reducers a result of `eff` can run: its own, and those `app.http` names for a status. */
function reducersOfResult(eff: EffectDef, sym: SymbolTable): ReducerDef[] {
  const { on401, on403, on5xx } = sym.app?.http ?? {};
  const forStatus = failsWithHttpError(eff.outType, sym) ? [on401, on403, on5xx] : [];
  return [...sym.reducers.values()].filter(
    (r) =>
      (r.on.kind === "EffectEvent" && r.on.effect === eff.name) ||
      forStatus.some((named) => named?.name === r.name),
  );
}

/** Every part of the input of `eff` that its own clauses and the reducers of its result read. */
function inputReads(eff: EffectDef, sym: SymbolTable): Path[] {
  const key = eff.policy?.kind === "PolLatestKey" ? eff.policy.key : undefined;
  const own = [eff.mapRequest, key].flatMap((e) => readsOf(INPUT, (visit) => walkExpr(e, visit)));
  const later = reducersOfResult(eff, sym).flatMap((r) => {
    const input = r.on.kind === "EffectEvent" ? r.on.binds[1]?.name : undefined;
    return input === undefined ? [] : readsOf(input, (visit) => walkStatements(r.do, visit));
  });
  return [...own, ...later];
}

/** The parts of `name` that the expressions `walk` visits read, each expression before its own. */
function readsOf(name: string, walk: (visit: (e: Expr) => void) => void): Path[] {
  const reads: Path[] = [];
  const passed = new Set<Expr>();
  walk((e) => {
    if (passed.has(e)) {
      if (e.kind === "FieldAccess") passed.add(e.base);
      return;
    }
    if (e.kind === "MethodCall" && name === INPUT) {
      // A fragment's `$1` is what the member hands it.
      const fragment = e.args[fragmentArgument(e.method)?.index ?? -1];
      walkExpr(fragment, (inner) => passed.add(inner));
    }
    const path = pathFrom(e, name);
    if (path === null) return;
    reads.push(path);
    if (e.kind === "FieldAccess") passed.add(e.base);
  });
  return reads;
}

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
