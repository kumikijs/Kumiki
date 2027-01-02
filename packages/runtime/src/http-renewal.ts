import type { EffectSpec, HttpRenewal, RenewableStatus, Renewals } from "./core/types.ts";
import { readStatus } from "./effects.ts";

/** How the runs of an effect that renews stand. */
type Runs = {
  /** The newest one, while it goes on. */
  latest?: Promise<void> | undefined;
  /** How many have ended, by which a request tells whether one did since it was sent. */
  ended: number;
  renewed: boolean;
};

/**
 * Has each request that fails with a status of `effects` wait for the effect named there, and sends
 * it again when that one answers `.ok`. All that fail meanwhile wait for the same run.
 */
export function httpRenewal(
  effects: Readonly<Partial<Record<RenewableStatus, string>>>,
): HttpRenewal {
  const renewing = new Set(Object.values(effects));
  const needed = (
    eff: Pick<EffectSpec, "name" | "httpError">,
    value: unknown,
  ): { status: RenewableStatus; effect: string } | undefined => {
    // One that is refused itself would wait for its own end, or for another that waits for it.
    const status = eff.httpError && !renewing.has(eff.name) ? readStatus(value) : null;
    if (status !== 401 && status !== 403) return undefined;
    const effect = effects[status];
    return effect === undefined ? undefined : { status, effect };
  };

  const start = (run: (effect: string, status: RenewableStatus) => void): Renewals => {
    const runsOf = new Map<string, Runs>(
      [...renewing].map((effect) => [effect, { ended: 0, renewed: false }]),
    );
    return {
      follow(effect, outcome) {
        const runs = runsOf.get(effect);
        if (!runs) return;
        const followed: Promise<void> = outcome.then((kind) => {
          // A newer run took its place, so what waits for this one waits for that.
          if (runs.latest !== followed) return runs.latest;
          runs.latest = undefined;
          runs.ended++;
          runs.renewed = kind === "ok";
          return undefined;
        });
        runs.latest = followed;
      },
      async through(eff, send, signal, onWait) {
        const before = new Map([...runsOf].map(([effect, { ended }]) => [effect, ended]));
        const result = await send();
        const need = result.kind === "err" ? needed(eff, result.value) : undefined;
        const runs = need && runsOf.get(need.effect);
        if (!runs || signal.aborted) return result;
        if (runs.ended === before.get(need.effect)) {
          if (!runs.latest) run(need.effect, need.status);
          const cancelled = new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true });
          });
          onWait(true);
          await Promise.race([runs.latest, cancelled]);
          onWait(false);
        }
        return runs.renewed || signal.aborted ? send() : result;
      },
    };
  };

  return { needed: (eff, value) => needed(eff, value) !== undefined, start };
}
