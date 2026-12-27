import { newId, readEnv } from "./env.ts";
import type { EffectSpec, EmitSpec } from "./types.ts";

// The id a reducer body keeps and the one the dispatcher runs the request under must agree, so
// both ask here. `latest` and `latest-per-key` run one request per key, and the id names it.
// Under every other policy each emit gets an id of its own. Inside a body its new part is recorded
// as an `effect-id` environment read, so replay yields the same id; a statement `emit` or an
// `app.init` entry is minted at dispatch, unrecorded, because no program value holds its id.
export function emitId(eff: Pick<EffectSpec, "policy"> | undefined, emit: EmitSpec): string {
  const p = eff?.policy;
  if (p?.kind === "latest") return `${emit.effect}:_`;
  if (p?.kind === "latest-per-key") return `${emit.effect}:${emit.key ?? p.keyOf(emit.args[0])}`;
  return emit.id ?? `${emit.effect}#${readEnv("effect-id", newId)}`;
}
