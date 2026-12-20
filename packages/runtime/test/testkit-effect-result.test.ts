import type { ReducerSpec } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { type KeeperApp, RUNNERS } from "./helpers/test-runners.ts";

/** An app of one reducer on `persist.<outcome>`, which keeps the payload it is handed in `seen`. */
function resultApp(outcome: "ok" | "err"): KeeperApp {
  const keep: ReducerSpec = {
    name: "keep",
    event: { kind: "effect", effect: "persist", outcome },
    apply: (_live, payload) => ({ slots: { seen: { ...payload } }, emits: [] }),
  };
  return {
    live: {} as Record<string, unknown>,
    slots: { seen: { value: null } },
    reducers: [keep],
    effects: {},
    caps: [],
    http: undefined,
  };
}

describe("a test hands an effect's outcome to its reducer by position, as a delivered result is", () => {
  it.each(RUNNERS)("in %s, .err's error and key", (_, run) => {
    expect(run(resultApp("err"), { error: "disk full", key: "draft" }).seen).toEqual({
      $1: "disk full",
      $2: "draft",
    });
  });

  it.each(RUNNERS)("in %s, .ok's value and key", (_, run) => {
    expect(run(resultApp("ok"), { value: 7, key: "n" }).seen).toEqual({ $1: 7, $2: "n" });
  });

  it.each(RUNNERS)("in %s, nothing but the two positions", (_, run) => {
    expect(run(resultApp("err"), { error: "x", el: "y", value: "z" }).seen).toEqual({
      $1: "x",
      $2: undefined,
    });
  });

  it.each(
    RUNNERS.flatMap(([runner, run]) =>
      (
        [
          ["ok", "value"],
          ["err", "error"],
        ] as const
      ).map(([outcome, field]) => ({ runner, run, outcome, field })),
    ),
  )("in $runner, fails a test whose .$outcome result is not a record", ({
    run,
    outcome,
    field,
  }) => {
    expect(() => run(resultApp(outcome), "boom" as unknown as Record<string, unknown>)).toThrow(
      `given.event hands reducer "keep" "boom", which is not a record of "${field}" and "key"`,
    );
  });
});
