import type { ReducerSpec } from "./core/types.ts";

/**
 * The most reducers that run one after another in a test, a replayed episode, a smoke run or a
 * scenario, with nothing waited for in between, the one that starts them included. A chain whose
 * reducers keep emitting would otherwise never return.
 */
export const CHAIN_LIMIT = 10000;

/** A chain stopped at {@link CHAIN_LIMIT} with `reducer` still to run, and how that reads. */
export type ChainCut = { reducer: string; message: string };

export function chainCut(reducer: string): ChainCut {
  const running = `effect chain still running after ${CHAIN_LIMIT} reducers`;
  return { reducer, message: `${running} — stopped, "${reducer}" not run` };
}

export type ChainGuard = {
  /** The reducers, none of which does anything once a chain of them was cut. */
  readonly reducers: ReducerSpec[];
  readonly cut: () => ChainCut | undefined;
  /** Leaves nothing for after the run. */
  readonly release: () => void;
};

/**
 * `reducers` of a mounted app, held to {@link CHAIN_LIMIT}. What follows a timer or a real request
 * starts a new count: a chain that waits for neither lets no timer run, so none puts it back.
 */
export function guardChains(reducers: readonly ReducerSpec[]): ChainGuard {
  // The page's own, which a scenario that gives the time replaces for the run.
  const { setTimeout, clearTimeout } = globalThis;
  let ran = 0;
  let turn: ReturnType<typeof setTimeout> | undefined;
  let cut: ChainCut | undefined;
  const nothing = (): ReturnType<ReducerSpec["apply"]> => ({ slots: {}, emits: [] });
  return {
    cut: () => cut,
    release: () => clearTimeout(turn),
    reducers: reducers.map((r) => ({
      ...r,
      apply: (live, payload) => {
        if (cut) return nothing();
        if (ran === CHAIN_LIMIT) {
          cut = chainCut(r.name);
          return nothing();
        }
        if (ran++ === 0) {
          turn = setTimeout(() => {
            ran = 0;
          });
        }
        return r.apply(live, payload);
      },
    })),
  };
}
