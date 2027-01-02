import { show } from "../stdlib.ts";
import { reportText } from "../testkit/expect.ts";
import type { ShownStep } from "./shown.ts";
import { type ExpectedEmit, effectOf, type Texts, textsOf } from "./vocabulary.ts";

export function readDottedPath(obj: Record<string, unknown>, path: string): unknown {
  let cur: unknown = obj;
  for (const seg of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/**
 * Partial structural match: every key/element in `want` must be present in `got`. An empty object
 * names no key to look for, so it matches only a value that has none. A `Bytes` is matched by its base64 text, the form a failure line writes it in, or by the bytes at its indexes.
 */
export function partialMatch(want: unknown, got: unknown): boolean {
  if (typeof want === "string" && got instanceof Uint8Array) return want === show(got);
  if (want === null || typeof want !== "object") return want === got;
  if (Array.isArray(want)) {
    if (!Array.isArray(got) || got.length !== want.length) return false;
    return want.every((w, i) => partialMatch(w, got[i]));
  }
  if (got === null || typeof got !== "object") return false;
  const g = got as Record<string, unknown>;
  const named = Object.entries(want as Record<string, unknown>);
  if (named.length === 0) return Object.keys(g).length === 0;
  return named.every(([k, w]) => partialMatch(w, g[k]));
}

/** A value in a scenario's failure line, written as a test report writes it. */
export const showValue: (v: unknown) => string = reportText;

type Emit = ShownStep["emits"][number];

/** An emit as a trace writes it. An effect declared `in=Unit` is emitted with nothing. */
export const describeEmit = ({ effect, args }: Emit): string =>
  `${effect}(${args.map((input) => (input === undefined || input === null ? "" : showValue(input))).join(", ")})`;

/** A failure line when `got` is not what `want` lists, effect by effect; `shown` is `got` as it may be printed. */
export function emitMismatches(
  want: readonly ExpectedEmit[] | undefined,
  got: readonly Emit[],
  shown: readonly Emit[],
): string[] {
  if (want === undefined) return [];
  const met =
    want.length === got.length &&
    want.every((w, i) => {
      const emit = got[i];
      return (
        emit?.effect === effectOf(w) &&
        (typeof w === "string" || !("input" in w) || partialMatch(w.input, emit.args[0] ?? null))
      );
    });
  if (met) return [];
  const wanted = want.map((w) =>
    typeof w === "string" || !("input" in w)
      ? effectOf(w)
      : describeEmit({ effect: w.effect, args: [w.input] }),
  );
  const list = (emits: readonly string[]): string => `[${emits.join(", ")}]`;
  return [`emits: expected ${list(wanted)}, got ${list(shown.map(describeEmit))}`];
}

/** One failure line per `expected` entry (slot name or dotted path) that `state` does not match. */
export function stateMismatches(
  expected: Record<string, unknown>,
  state: Record<string, unknown>,
): string[] {
  const failures: string[] = [];
  for (const [key, want] of Object.entries(expected)) {
    const got = readDottedPath(state, key);
    if (!partialMatch(want, got)) {
      failures.push(`state ${key}: expected ${showValue(want)}, got ${showValue(got)}`);
    }
  }
  return failures;
}

/** One failure line per substring `text` lacks or carries against the expectation; `what` names the text. */
export function textMismatches(
  expect: { domIncludes?: Texts; domExcludes?: Texts },
  text: string,
  what: string,
): string[] {
  const failures: string[] = [];
  for (const s of textsOf(expect.domIncludes)) {
    if (!text.includes(s)) failures.push(`${what} should include "${s}"`);
  }
  for (const s of textsOf(expect.domExcludes)) {
    if (text.includes(s)) failures.push(`${what} should NOT include "${s}"`);
  }
  return failures;
}
