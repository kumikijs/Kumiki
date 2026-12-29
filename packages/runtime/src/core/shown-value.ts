/** What stands in a log or a report for a text a `volatile` slot holds. */
export const VOLATILE_TEXT = "[volatile]";

/**
 * A value as a `[kumiki]` report shows it: as JSON, a non-finite number as itself, cut to 120
 * characters. A `Date` and a `bigint` name their kind, as JSON would show a `Date` as text that
 * reads as a valid `Time`, and could not show a `bigint` at all.
 */
export function showReportedValue(value: unknown): string {
  if (typeof value === "number" && !Number.isFinite(value)) return String(value);
  if (typeof value === "bigint") return `a bigint (${value})`;
  if (value instanceof Date) {
    return `a Date (${Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString()})`;
  }
  let shown: string;
  try {
    shown = JSON.stringify(value) ?? String(value);
  } catch {
    shown = String(value);
  }
  return shown.length > 120 ? `${shown.slice(0, 117)}...` : shown;
}
