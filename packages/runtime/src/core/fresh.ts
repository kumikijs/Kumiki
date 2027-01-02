import type { EffectSpec } from "./types.ts";

/** When the last `ok` of each `share` key stops being fresh, by the `EffectId` of its requests. */
export type FreshOks = Map<string, number>;

export const isFresh = (oks: FreshOks, id: string): boolean => (oks.get(id) ?? 0) > Date.now();

/** Notes an `ok` of the request `id`, where its `policy` keeps one fresh. */
export function keepFresh(oks: FreshOks, policy: EffectSpec["policy"], id: string): void {
  if (policy?.kind !== "share" || policy.freshMs === 0) return;
  const now = Date.now();
  for (const [other, until] of oks) if (until <= now) oks.delete(other);
  oks.set(id, now + policy.freshMs);
}
