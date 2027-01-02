import { type AppShape, runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

/** An app that emits `load` as it mounts, and keeps its answer in `got`. */
const loading = (): AppShape =>
  bareApp({
    slots: { got: { value: "nothing" } },
    effects: {
      load: { name: "load", cap: "", invoke: async () => ({ kind: "ok", value: null }) },
    },
    init: [{ effect: "load", args: [] }],
    reducers: [
      {
        name: "loaded",
        event: { kind: "effect", effect: "load", outcome: "ok" },
        apply: (_s, p) => ({ slots: { got: p.$1 }, emits: [] }),
      },
    ],
    root: () => ({ kind: "column", children: [] }),
  });

const steps = [
  { expect: { state: { got: "nothing" } } },
  { do: { wait: 150 }, expect: { state: { got: "late" } } },
];
const late = { outcome: "ok" as const, value: "late", after: 120 };

describe("a scripted result with an `after`", () => {
  it.each([
    ["of an effect", { effects: { load: [late] } }],
    ["of the default", { defaultEffect: late }],
  ])("%s arrives once that time has passed", async (_, scripts) => {
    const { ok, steps: ran } = await runScenario(loading(), freshRoot(), { ...scripts, steps });
    expect(ran.flatMap((s) => s.failures)).toEqual([]);
    expect(ok).toBe(true);
  });
});
