import { nearestNames } from "./text-distance.ts";

/** The words a `{dispatch}` step and a replayed episode both use for a reducer name none of `names` matches. */
export function noReducerNamed(written: string, names: Iterable<string>): string {
  return noneNamed("reducer", written, names);
}

/** The words a scenario's scripted results use for an effect name none of `names` matches. */
export function noEffectNamed(written: string, names: Iterable<string>): string {
  return noneNamed("effect", written, names);
}

/** The words a replayed bind write uses for a slot name none of `names` matches. */
export function noSlotNamed(written: string, names: Iterable<string>): string {
  return noneNamed("slot", written, names);
}

function noneNamed(what: string, written: string, names: Iterable<string>): string {
  return `no ${what} named "${written}"${didYouMean(written, names)}`;
}

/** ` — did you mean "<name>"?` for the names closest to `written`, or nothing when none is close. */
export function didYouMean(written: string, names: Iterable<string>): string {
  const near = nearestNames(written, names);
  // A tie names every name in it, so declaration order does not answer what distance does not.
  return near.length === 0 ? "" : ` — did you mean ${orList(near)}?`;
}

/** A reducer as a `{dispatch}` step sees it: its name, and the id it is scoped to. */
export type DispatchTarget = {
  name: string;
  /** `on=ui.click(Tile#id)`'s id, or `null` for a reducer that matches every instance. */
  id: string | null;
};

export function dispatchFault(
  written: string,
  payload: Record<string, unknown>,
  targets: readonly DispatchTarget[],
): string | undefined {
  const target = targets.find((t) => t.name === written);
  if (!target) {
    return noReducerNamed(
      written,
      targets.map((t) => t.name),
    );
  }
  if (target.id !== null && payload.id !== target.id) {
    return (
      `reducer "${written}" is scoped to #${target.id}, so this step drives nothing` +
      ` — pass payload {"id": "${target.id}"}`
    );
  }
  return undefined;
}

/** `"a"`, `"a" or "b"`, `"a", "b" or "c"`. */
function orList(names: readonly string[]): string {
  const quoted = names.map((n) => `"${n}"`);
  const last = quoted.pop() ?? "";
  return quoted.length === 0 ? last : `${quoted.join(", ")} or ${last}`;
}
