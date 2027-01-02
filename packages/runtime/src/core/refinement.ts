import type { PathSegment } from "./path.ts";
import { showReportedValue, VOLATILE_TEXT } from "./shown-value.ts";
import type { RefinementNaming, RefinementStep, RefusedWrite, SlotMeta } from "./slot-write.ts";

export function showRefinementPath(path: readonly RefinementStep[]): string {
  return path
    .map((step) => {
      if (typeof step === "string") return `.${step}`;
      if (typeof step === "number") return `[${step}]`;
      if ("variant" in step)
        return step.payload === undefined
          ? `.${step.variant}`
          : `.${step.variant}[${step.payload}]`;
      if ("key" in step) return `.keys[${JSON.stringify(step.key)}]`;
      if ("entry" in step) return `[${JSON.stringify(step.entry)}]`;
      return `{${JSON.stringify(step.member)}}`;
    })
    .join("");
}

export function showRefinementFailure(f: {
  kind?: string;
  args?: readonly (number | string)[];
  path?: readonly RefinementStep[];
}): string {
  const pred =
    f.kind === undefined
      ? "its refinement"
      : f.args && f.args.length > 0
        ? `${f.kind}(${f.args.join(", ")})`
        : f.kind;
  const at = f.path && f.path.length > 0 ? ` at ${showRefinementPath(f.path)}` : "";
  return `${pred}${at}`;
}

/** With `initial`, the failure that keeps `value` from being written: see `slotAccepts`. */
export function failedRefinement(
  value: unknown,
  meta: RefinementNaming | undefined,
  at?: readonly PathSegment[],
  initial?: unknown,
): { kind?: string; args?: (number | string)[]; path?: readonly RefinementStep[] } {
  // A type with predicates below its own chain answers with the failure itself, which is the only reader that can say *where* inside the value.
  if (meta?.refineFailure) {
    const deep = meta.refineFailure(value, at, initial);
    if (!deep) return {};
    return deep.path.length === 0 ? { kind: deep.kind, args: deep.args } : deep;
  }
  const part = meta?.refineAll?.find((p) => !p.refine(value));
  if (part) return { kind: part.kind, args: part.args ?? [] };
  const named: { kind?: string; args?: (number | string)[] } = {};
  if (meta?.refineKind !== undefined) named.kind = meta.refineKind;
  if (meta?.refineArgs) named.args = meta.refineArgs;
  return named;
}

/** One slot in a reducer batch whose new value its refinement refuses. */
export type RefinementRejection = {
  slot: string;
  value: unknown;
  /** The predicate name + args, when the slot carries them (`between`, [0, 3]). */
  kind?: string;
  args?: (number | string)[];
  /**
   * Where inside the value the predicate failed, when that is not the value
   * itself — see {@link RefinementFailure}.
   */
  path?: readonly RefinementStep[];
};

/** Each of `refused` with the predicate that refused it, as its slot's meta names it. */
export function namedRejections(
  refused: readonly RefusedWrite[],
  slotMetas: Record<string, RefinementNaming>,
): RefinementRejection[] {
  return refused.map(({ slot, value }) => ({
    slot,
    value,
    ...failedRefinement(value, slotMetas[slot], undefined, slotMetas[slot]?.value),
  }));
}

/**
 * `rejection` as the console says it. The console may be kept as the episode log is, so what a
 * `volatile` slot refused is not in it, nor where in that value, which may quote a key or a member
 * of it.
 */
function forConsole(
  { path, ...rejection }: RefinementRejection,
  meta: Pick<SlotMeta, "volatile"> | undefined,
): RefinementRejection {
  return meta?.volatile
    ? { ...rejection, value: VOLATILE_TEXT }
    : { ...rejection, ...(path && { path }) };
}

/** `slot "count" cannot hold 4 (between(0, 3))`, for the console. */
export const describeForConsole = (
  rejection: RefinementRejection,
  meta: Pick<SlotMeta, "volatile"> | undefined,
): string => describeRejection(forConsole(rejection, meta));

/** Says on the console that `reducer`'s batch did not commit, and which writes kept it from that. */
export function reportRejectedBatch(
  reducer: string,
  refused: readonly RefusedWrite[],
  slotMetas: Record<string, RefinementNaming & Pick<SlotMeta, "volatile">>,
): void {
  const rejections = namedRejections(refused, slotMetas).map((rejection) =>
    forConsole(rejection, slotMetas[rejection.slot]),
  );
  const why = rejectedBatchText(reducer, rejections);
  console.error(`[kumiki] ${why}. No slot was written and no effect was emitted.`);
}

function describeRejection(r: RefinementRejection): string {
  return `slot ${JSON.stringify(r.slot)} cannot hold ${showReportedValue(r.value)} (${showRefinementFailure(r)})`;
}

/** `reducer "bump" was rejected: slot "count" cannot hold 4 (between(0, 3))`, as the report above and a property-test trial's failure both say it. */
export function rejectedBatchText(
  reducer: string,
  rejections: readonly RefinementRejection[],
): string {
  return `reducer ${JSON.stringify(reducer)} was rejected: ${rejections.map(describeRejection).join(", ")}`;
}
