import { newId, readEnv } from "./env.ts";
import type { EffectSpec, EmitSpec } from "./types.ts";

type Policy = EffectSpec["policy"];
type KeyedPolicy = Extract<Policy, { keyOf: unknown }>;

/** What the requests a policy runs are told apart by, which the ids it gives them are made of. */
export type Apart =
  /** The effect has one at a time, `<effect>:_`. */
  | "effect"
  /** Each key has one at a time, `<effect>:<key>`. */
  | "key"
  /** Each emit has its own, `<effect>#<id>`. */
  | "emit";

export function requestsApartBy(policy: Policy): Apart {
  if (policy === undefined) return "emit";
  if ("keyOf" in policy) return "key";
  return policy.kind === "latest" || policy.kind === "skip-while-running" ? "effect" : "emit";
}

/** `policy` where it has a key. */
export function keyedPolicy(policy: Policy): KeyedPolicy | undefined {
  return policy && "keyOf" in policy ? policy : undefined;
}

// The id a reducer body keeps and the one the dispatcher runs the request under must agree, so
// both ask here. An emit's own id, inside a body, has its new part recorded as an `effect-id`
// environment read, so replay yields the same id; a statement `emit` or an `app.init` entry is
// minted at dispatch, unrecorded, because no program value holds its id.
export function emitId(eff: Pick<EffectSpec, "policy"> | undefined, emit: EmitSpec): string {
  const keyed = keyedPolicy(eff?.policy);
  if (keyed) return `${emit.effect}:${emit.key ?? keyed.keyOf(emit.args[0])}`;
  if (requestsApartBy(eff?.policy) === "effect") return `${emit.effect}:_`;
  return emit.id ?? `${emit.effect}#${readEnv("effect-id", newId)}`;
}
