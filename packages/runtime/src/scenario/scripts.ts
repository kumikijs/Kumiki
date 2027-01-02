import { type AppShape, type EffectResult, type EffectSpec, own } from "../core/types.ts";
import { sleep, standInValue, wholeHttpError } from "../effects.ts";
import { check } from "../effects-decode.ts";
import type { EffectScript, ScriptedResult } from "./vocabulary.ts";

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

/** Per effect, the results each of its emits is answered with in turn, the last one repeated. */
export type EffectScripts = Readonly<Record<string, readonly EffectScript[]>>;

type Invoke = EffectSpec["invoke"];

/** What answers `eff` from `scripts`, and with `otherwise` where they have nothing for it. */
export function scriptedInvokes(
  scripts: EffectScripts,
  otherwise: ScriptedResult,
): (eff: EffectSpec) => Invoke {
  const answered = new Map<string, number>();
  return (eff) => async (_input, _caps, signal, item) => {
    // Only `otherwise`, one value for effects of several types, can be none of this one's.
    const given = (outcome: ScriptedResult["outcome"], value: unknown): unknown => {
      const read = readScripted(eff, outcome, value);
      return read.ok ? read.value : standInValue(eff, outcome, value);
    };
    const queue = own(scripts, eff.name) ?? [];
    const turn = answered.get(eff.name) ?? 0;
    answered.set(eff.name, turn + 1);
    const script: EffectScript = queue[Math.min(turn, queue.length - 1)] ?? otherwise;
    const { outcome, value } = script;
    for (const scripted of "items" in script ? script.items : []) {
      if (scripted.after) await sleep(scripted.after, signal);
      if (!signal.aborted) item(given("ok", scripted.value));
    }
    if (outcome === undefined) return new Promise<EffectResult>(() => {});
    if (script.after) await sleep(script.after, signal);
    return {
      kind: outcome,
      value: eff.stream && outcome === "ok" ? (value ?? null) : given(outcome, value),
    };
  };
}

/**
 * Has each effect of `app` invoked as `invokeOf` says, until the function it returns is called.
 * `declared` is false of a standard effect: the mount installs those over what stands under their
 * names, and runs `app.init` before it returns, so each is replaced as it is put there.
 */
export function replaceInvokes(
  app: AppShape,
  invokeOf: (eff: EffectSpec, declared: boolean) => Invoke,
): () => void {
  const { effects } = app;
  const replaced = (eff: EffectSpec, declared: boolean): EffectSpec => {
    const invoke = invokeOf(eff, declared);
    if (invoke === eff.invoke) return eff;
    // What is scripted was read already, by what reads scripts.
    const { holds: _, ...scripted } = eff;
    return { ...scripted, invoke };
  };
  const all = Object.fromEntries(
    Object.entries(effects).map(([name, eff]) => [name, replaced(eff, true)]),
  );
  app.effects = new Proxy(all, {
    set: (target, name, eff: EffectSpec) => Reflect.set(target, name, replaced(eff, false)),
  });
  return () => {
    app.effects = effects;
  };
}
