import type { EffectResult, EffectSpec } from "./types.ts";

/**
 * The invoke of a standard effect: a host provider for `cap` answers in place of `fn`. The registry
 * may answer with this very invoke, since it stands in for the provider the host did not give.
 */
export function overridableInvoke(
  cap: string,
  fn: (input: unknown, signal: AbortSignal) => Promise<EffectResult>,
): EffectSpec["invoke"] {
  const invoke: EffectSpec["invoke"] = async (input, caps, signal, item) => {
    const p = caps.provider(cap);
    return p && p !== invoke ? p(input, caps, signal, item) : fn(input, signal);
  };
  return invoke;
}
