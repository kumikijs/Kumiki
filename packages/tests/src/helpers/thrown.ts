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
