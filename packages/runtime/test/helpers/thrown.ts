/**
 * What `run` threw, or `undefined` when it threw nothing, so a thrown value that is not an `Error`
 * can be compared too.
 */
export function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (e) {
    return e;
  }
  return undefined;
}

/** The `message` of a thrown value, whatever its type, for comparing it or a list of them. */
export const messageOf = (e: unknown): unknown => (e as { message?: unknown }).message;
