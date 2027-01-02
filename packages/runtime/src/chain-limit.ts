import type { ReducerSpec } from "./core/types.ts";

/**
 * The most reducers that run one after another in a test, a replayed episode, a smoke run or a
 * scenario, with nothing waited for in between, the one that starts them included. A chain whose
 * reducers keep emitting would otherwise never return.
 */
export const CHAIN_LIMIT = 10000;

/**
 * The most that a mounted app runs in all with nothing waited for. A chain that doubles at each
 * step runs this many long before it is {@link CHAIN_LIMIT} long.
 */
export const RUN_LIMIT = 100000;

/** A chain stopped after `ran` reducers with `reducer` still to run, and how that reads. */
export type ChainCut = { reducer: string; message: string };

export function chainCut(reducer: string, ran: number = CHAIN_LIMIT): ChainCut {
  const running = `effect chain still running after ${ran} reducers`;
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
 * `reducers` of a mounted app, held to {@link CHAIN_LIMIT} where they follow from one another, which
 * the many items of one stream do not, and to {@link RUN_LIMIT} in all. What follows a timer or a
 * real request starts a new count: a chain that waits for neither lets no timer run, so none puts it
 * back.
 */
export function guardChains(reducers: readonly ReducerSpec[]): ChainGuard {
  // The page's own, which a scenario that gives the time replaces for the run.
  const { setTimeout, clearTimeout } = globalThis;
  let ran = 0;
  /** The longest chain that ends in an emit of each effect, and in any emit. */
  const chains = new Map<string, number>();
  let longest = 0;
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
        const { event } = r;
        const before = event.kind === "effect" ? (chains.get(event.effect) ?? 0) : longest;
        if (before === CHAIN_LIMIT || ran === RUN_LIMIT) {
          cut = chainCut(r.name, before === CHAIN_LIMIT ? CHAIN_LIMIT : RUN_LIMIT);
          return nothing();
        }
        if (ran++ === 0) {
          turn = setTimeout(() => {
            ran = longest = 0;
            chains.clear();
          });
        }
        const batch = r.apply(live, payload);
        for (const { effect } of batch.emits) {
          chains.set(effect, Math.max(before + 1, chains.get(effect) ?? 0));
          longest = Math.max(before + 1, longest);
        }
        return batch;
      },
    })),
  };
}
