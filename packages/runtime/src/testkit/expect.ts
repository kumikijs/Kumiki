import { show } from "../stdlib.ts";
import { shownPattern, wildcardEqual } from "./wildcard.ts";

export type TestResult = {
  name: string;
  pass: boolean;
  expected?: string;
  actual?: string;
  diffAt?: string;
  /**
   * The values at the divergence point, when the runner can isolate one.
   */
  leaf?: { expected: unknown; actual: unknown };
  /** Number of generated cases run by a `property-test` (for the `(N cases)` tag). */
  cases?: number;
  /** Wall-clock milliseconds the test took (filled in by the runner). */
  ms?: number;
  /** What a test's body threw, as `kumiki test` prints it; set only when it threw. */
  error?: string;
};

/**
 * A value as a test report writes it: its JSON, except for the two kinds JSON has no form for,
 * which are written as `.show` writes them. A `Bytes` is its base64 text, in quotes, and a number
 * that is not finite is `NaN`, `Infinity` or `-Infinity`. JSON would write the bytes as an object
 * keyed by index and each such number as `null`, values no program holds.
 */
export function reportText(v: unknown): string {
  try {
    return written(v) ?? String(v);
  } catch {
    return String(v);
  }
}

// `undefined` where JSON writes nothing: a field holding it is left out, and an element is `null`.
function written(v: unknown): string | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? JSON.stringify(v) : String(v);
  if (v instanceof Uint8Array) return JSON.stringify(show(v));
  if (Array.isArray(v)) return `[${Array.from(v, (x) => written(x) ?? "null").join(",")}]`;
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  const fields = Object.entries(v).flatMap(([k, x]) => {
    const text = written(x);
    return text === undefined ? [] : [`${JSON.stringify(k)}:${text}`];
  });
  return `{${fields.join(",")}}`;
}

function panicLine(panic: string): string {
  return `panic: ${reportText(panic)}`;
}

/** One report for a panic where a result was expected, so every runner prints it in the same lines. */
export function unexpectedPanic(name: string, expected: string, panic: string): TestResult {
  return { name, pass: false, expected, actual: panicLine(panic), diffAt: "(unexpected panic)" };
}

type StateExpect = {
  kind: "state";
  slots: Record<string, unknown>;
  effects: { effect: string; args: unknown[]; argsSpecified?: boolean; refetch?: boolean }[];
};

export type ReducerExpect =
  | {
      kind: "panic";
      message: string;
      /** What a mocked chain in which a reducer panicked ends at. */
      left?: StateExpect;
    }
  | StateExpect;

/** A reducer-test's `expect` as its test evaluated it: the expectation, or the panic that stopped it. */
export type EvaluatedExpect = ReducerExpect | { kind: "unevaluated"; panic: string };

/**
 * An `expect` that panicked has nothing to compare, so its test fails on the expectation itself,
 * whatever the reducer did: in a reducer's place its panic would read as the reducer's.
 */
export function unevaluatedExpect(name: string, panic: string): TestResult {
  return {
    name,
    pass: false,
    expected: "an expect that evaluates",
    actual: panicLine(panic),
    diffAt: "(expect)",
  };
}

function comparePanic(name: string, expected: string, panic: string | null): TestResult {
  // Every message contains the empty text. The checker refuses `""` in source, but an expression
  // that evaluates to it lands here.
  if (expected === "") {
    return {
      name,
      pass: false,
      expected: "a part of the panic's message",
      actual: `expect.panic = ${reportText(expected)}`,
      diffAt: "(panic)",
    };
  }
  const pass = panic !== null && String(panic).includes(expected);
  return {
    name,
    pass,
    expected: panicLine(expected),
    actual: panic === null ? "(no panic)" : panicLine(panic),
    ...(pass ? {} : { diffAt: "(panic)" }),
  };
}

/** An emit as a program names it. */
const nameOf = ({ effect, refetch }: { effect: string; refetch?: boolean }): string =>
  refetch ? `${effect}.refetch` : effect;

export function compareReducerExpect(
  name: string,
  finalSlots: Record<string, unknown>,
  emits: { effect: string; args: unknown[]; refetch?: boolean }[],
  panic: string | null,
  expect: ReducerExpect,
  unhandledErr: string | null = null,
): TestResult {
  if (expect.kind === "panic") {
    const verdict = comparePanic(name, expect.message, panic);
    if (!verdict.pass || expect.left === undefined) return verdict;
    return compareReducerExpect(name, finalSlots, emits, null, expect.left, unhandledErr);
  }
  const wantedSlots = reportText(shownPattern(expect.slots, finalSlots));
  if (panic !== null) return unexpectedPanic(name, wantedSlots, panic);
  if (unhandledErr !== null) {
    return {
      name,
      pass: false,
      expected: wantedSlots,
      actual: `unhandled effect error: ${unhandledErr} (no .err reducer)`,
      diffAt: "(unhandled effect error)",
    };
  }
  let diffAt: string | undefined;
  let leaf: { expected: unknown; actual: unknown } | undefined;
  for (const k of Object.keys(expect.slots)) {
    // Wildcard-aware: `expect` is the pattern, `finalSlots[k]` the value.
    if (!wildcardEqual(expect.slots[k], finalSlots[k], finalSlots)) {
      diffAt = `slots.${k}`;
      leaf = { expected: shownPattern(expect.slots[k], finalSlots), actual: finalSlots[k] };
      break;
    }
  }
  if (diffAt === undefined) {
    if (emits.length !== expect.effects.length) {
      diffAt = "effects.length";
    } else {
      for (let i = 0; i < expect.effects.length; i++) {
        const ex = expect.effects[i];
        const ac = emits[i];
        if (!ex || !ac || nameOf(ex) !== nameOf(ac)) {
          diffAt = `effects[${i}].effect`;
          break;
        }
        if (ex.argsSpecified && !wildcardEqual(ex.args, ac.args, finalSlots)) {
          diffAt = `effects[${i}].args`;
          leaf = { expected: shownPattern(ex.args, finalSlots), actual: ac.args };
          break;
        }
      }
    }
  }
  // An assigning loop would drop a slot named "__proto__".
  const pickExpected = (s: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.keys(expect.slots).map((k) => [k, s[k]]));
  return {
    name,
    pass: diffAt === undefined,
    expected: `slots=${wantedSlots} effects=${reportText(expect.effects.map(nameOf))}`,
    actual: `slots=${reportText(pickExpected(finalSlots))} effects=${reportText(emits.map(nameOf))}`,
    ...(diffAt ? { diffAt } : {}),
    ...(leaf ? { leaf } : {}),
  };
}
