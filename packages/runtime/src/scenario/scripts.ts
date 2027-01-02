import type { EffectSpec } from "../core/types.ts";
import { standInValue, wholeHttpError } from "../effects.ts";
import { check } from "../effects-decode.ts";

/** What a script for an effect is read by. */
export type ScriptedFor = Pick<EffectSpec, "stream" | "errOf" | "httpError" | "scripted">;

/** What a scripted `value` hands the reducers of `eff`, or why its `out=` declares no such value. */
export function readScripted(
  eff: ScriptedFor | undefined,
  outcome: "ok" | "err",
  value: unknown,
): ReturnType<typeof check> {
  const given = standInValue(eff, outcome, value);
  const whole = outcome === "err" && eff?.httpError ? wholeHttpError(given) : given;
  const reads = outcome === "ok" ? eff?.scripted?.gives : eff?.scripted?.fails;
  return reads ? check(reads, whole) : { ok: true, value: whole };
}
