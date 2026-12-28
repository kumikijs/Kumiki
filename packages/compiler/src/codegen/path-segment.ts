import type { Expr } from "../ast.ts";

export type BindSegment = string | { get: true } | { at: unknown };

/** `.get`, as the setter reads it. */
export const UNWRAP_SEGMENT: { get: true } = { get: true };

/**
 * A step holds the key's expression because the key is evaluated where the path
 * is: in the reducer for `xs[i] := v`, on every render of the tile for `bind=xs[i]`
 * or `error(field=xs[i])`.
 */
export type PathStep = string | { get: true } | { at: Expr };

export function isUnwrapStep(field: string, accessKind?: "field" | "shortcut"): boolean {
  return accessKind !== "field" && field === "get";
}

export function indexSegmentJs(keyJs: string): string {
  return `{ at: ${keyJs} }`;
}

/** The segment of an entry a reducer writes: see `PathSegment` in the runtime's `core/path.ts`. */
function putSegmentJs(keyJs: string): string {
  return `{ at: ${keyJs}, put: true }`;
}

/** `step` as the JS that evaluates to its segment, its key lowered by `keyJs`. */
export function segmentJs(step: PathStep, keyJs: (key: Expr) => string, put = false): string {
  if (typeof step === "string") return JSON.stringify(step);
  if (!("at" in step)) return JSON.stringify(UNWRAP_SEGMENT);
  return (put ? putSegmentJs : indexSegmentJs)(keyJs(step.at));
}
