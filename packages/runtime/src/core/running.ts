import { emitId, requestsApartBy } from "./emit-id.ts";
import { type EffectSpec, own } from "./types.ts";
import { valueEqual } from "./value-equal.ts";

/** An emit that has had no result yet, whether its request is under way or waits for its turn. */
export type Unanswered = { readonly name: string; readonly id: string; readonly input: unknown };

/** Whether the request `id` names is one of `emits`. */
export function isUnanswered(emits: Iterable<Unanswered>, id: string): boolean {
  for (const emit of emits) if (emit.id === id) return true;
  return false;
}

/**
 * Whether one of `emits` is of `effect` and, where `about` holds an input, was emitted with it. Of
 * an effect whose policy has a key, inputs of one key count as one.
 */
export function anyRunning(
  app: { readonly effects: Readonly<Record<string, Pick<EffectSpec, "policy">>> },
  emits: Iterable<Unanswered>,
  effect: string,
  about: readonly unknown[],
): boolean {
  const eff = own(app.effects, effect);
  const keyed = requestsApartBy(eff?.policy) === "key";
  const id = keyed && about.length > 0 ? emitId(eff, { effect, args: [...about] }) : undefined;
  for (const emit of emits) {
    if (emit.name !== effect) continue;
    if (about.length === 0) return true;
    if (keyed ? emit.id === id : valueEqual(emit.input ?? null, about[0] ?? null)) return true;
  }
  return false;
}
