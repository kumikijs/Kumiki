import type { ReducerSpec } from "@kumikijs/runtime";
import { beforeEach, describe, expect, it } from "vitest";
import { CHAIN_LIMIT, type ChainGuard, guardChains, RUN_LIMIT } from "../src/chain-limit.ts";
import { lifecycleReducer } from "./helpers/app.ts";

const aMacrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

describe("a chain of reducers in a run", () => {
  let chains: ChainGuard;
  let applied: number;

  beforeEach(() => {
    applied = 0;
    const counts: ReducerSpec["apply"] = () => {
      applied += 1;
      return { slots: {}, emits: [{ effect: "more", args: [] }] };
    };
    chains = guardChains([{ ...lifecycleReducer("app.never", counts), name: "again" }]);
  });

  const run = (times: number): void => {
    for (let i = 0; i < times; i++) chains.reducers[0]?.apply({}, {});
  };

  it("runs up to the limit, and is cut at the next reducer, after which none does anything", () => {
    run(CHAIN_LIMIT);
    expect(chains.cut()).toBeUndefined();
    run(1);
    expect(chains.cut()).toEqual({
      reducer: "again",
      message: `effect chain still running after ${CHAIN_LIMIT} reducers — stopped, "again" not run`,
    });
    expect(chains.reducers[0]?.apply({}, {})).toEqual({ slots: {}, emits: [] });
    expect(applied).toBe(CHAIN_LIMIT);
  });

  it("is not cut for as many answers as one emit has, whatever each of them emits", () => {
    const answers = guardChains([
      {
        name: "part",
        event: { kind: "effect", effect: "ask", outcome: "item" },
        apply: () => ({ slots: {}, emits: [{ effect: "save", args: [] }] }),
      },
      {
        name: "saved",
        event: { kind: "effect", effect: "save", outcome: "ok" },
        apply: () => ({ slots: {}, emits: [] }),
      },
    ]);
    for (let i = 0; i <= CHAIN_LIMIT; i++) {
      for (const r of answers.reducers) r.apply({}, {});
    }
    expect(answers.cut()).toBeUndefined();
    while (answers.cut() === undefined) answers.reducers[1]?.apply({}, {});
    expect(answers.cut()?.message).toBe(
      `effect chain still running after ${RUN_LIMIT} reducers — stopped, "saved" not run`,
    );
    answers.release();
  });

  it("goes on past the limit where it waits in between", async () => {
    for (let i = 0; i < 3; i++) {
      run(CHAIN_LIMIT);
      await aMacrotask();
    }
    expect(chains.cut()).toBeUndefined();
    expect(applied).toBe(3 * CHAIN_LIMIT);
  });
});
