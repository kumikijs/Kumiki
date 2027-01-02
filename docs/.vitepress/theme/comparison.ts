/** One thing measured on both sides, in a unit where less is better. */
export type Measure = { label: string; react: number; kumiki: number; unit?: string };

export type Difference = { better: "kumiki" | "react" | null; ratio: number };

/** Below this the two are as good as each other: a few lines more or less would turn them. */
const EVEN_BELOW = 1.05;

/** Which side takes less, and how many times as much the other takes. */
export function difference({ react, kumiki }: Pick<Measure, "react" | "kumiki">): Difference {
  const ratio = Math.max(react, kumiki) / Math.min(react, kumiki);
  if (ratio < EVEN_BELOW) return { better: null, ratio };
  return { better: kumiki < react ? "kumiki" : "react", ratio };
}

/** A figure as it is read: dollars to a tenth of a cent, anything else grouped. */
export function figure(value: number, unit?: string): string {
  if (unit === "$") return `$${value.toFixed(3)}`;
  const grouped = value.toLocaleString("en-US");
  return unit ? `${grouped} ${unit}` : grouped;
}
