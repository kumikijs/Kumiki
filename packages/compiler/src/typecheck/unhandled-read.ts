import type { EffectDef, Expr, Program } from "../ast.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { forEachLiteral, writtenCalls } from "./request-fields.ts";

/** The capabilities that read back what the program, or an earlier release of it, stored. */
const READS: ReadonlySet<string> = new Set(["storage.read", "session.read", "indexed.read"]);

/** Notes that `eff` reads by a type where the request `e` it is given writes a `Decoder.Json`. */
export function noteTypedRead(e: Expr, eff: EffectDef, sym: SymbolTable, ctx: Ctx): void {
  if (!READS.has(eff.cap)) return;
  forEachLiteral(e, sym, ctx, (named) => {
    const decode = named.find((f) => f.name === "decode");
    if (decode && writtenCalls(decode.value).some((call) => call.callee === "Decoder.Json")) {
      sym.typedReads.add(eff.name);
    }
  });
}

/** W0229 for each read by a type whose answer a reducer takes and whose failure none does. */
export function unhandledReads(program: Program, sym: SymbolTable): KumikiError[] {
  const taken = { item: new Set<string>(), ok: new Set<string>(), err: new Set<string>() };
  for (const def of program.defs) {
    if (def.kind !== "ReducerDef" || def.on.kind !== "EffectEvent") continue;
    taken[def.on.outcome].add(def.on.effect);
  }
  return [...sym.typedReads]
    .filter((name) => taken.ok.has(name) && !taken.err.has(name))
    .flatMap((name) => sym.effects.get(name) ?? [])
    .map((eff) => ({
      code: "W0229",
      kind: "unhandled-read-failure",
      severity: "warning",
      message:
        `Effect "${eff.name}" reads what ${eff.cap} holds by a type, and no reducer takes its .err: ` +
        "a value the type refuses, such as one an earlier release stored, looks to the program like " +
        "none, and the next write replaces it. Add a reducer " +
        `on=${eff.name}.err($why, _) that keeps the program from writing`,
      pos: eff.pos,
    }));
}
