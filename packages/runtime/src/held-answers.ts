import type { EffectResult } from "./core/types.ts";
import { shownResult } from "./core.ts";
import { check, type Decode } from "./effects-decode.ts";

const messageOf = (value: unknown): string | undefined => {
  const { message, ...more } = (value ?? {}) as { message?: unknown };
  return typeof message === "string" && Object.keys(more).length === 0 ? message : undefined;
};

/**
 * Reads what answers the effect `name` as what its `out=` declares, since no type of the program
 * holds the host's code: `gives` reads an ok or an item, and `fails` an err. What is no such value
 * is the err that says so. One that the effect declares no error for is marked `unheld`, and has no
 * reducer to go to.
 */
export function holdAnswer(
  name: string,
  cap: string,
  gives: Decode = "json",
  fails: Decode = "json",
): (result: EffectResult) => EffectResult {
  return (result) => {
    const value = result.value ?? null;
    const read = check(result.kind === "ok" ? gives : fails, value);
    if (read.ok) return { ...result, value: read.value };
    const why = `the ${result.kind} of effect "${name}" (${cap}) does not fit its out=: ${read.why}, not ${shownResult(value)}`;
    const failed: EffectResult = result.kind === "err" ? result : { kind: "err", value };
    const message = result.kind === "err" ? messageOf(value) : undefined;
    for (const said of message === undefined ? [{ message: why }, why] : [message]) {
      const err = check(fails, said);
      if (err.ok) return { ...failed, value: err.value };
    }
    return { ...failed, value: { message: why }, unheld: true };
  };
}
