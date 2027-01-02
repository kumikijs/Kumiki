import { type AppShape, runScenario, type Scenario } from "@kumikijs/runtime";
import { expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

/** An app that opens the stream `chat` as it mounts, and keeps all it is told in `got`. */
const chatting = (): AppShape =>
  bareApp({
    slots: { got: { value: "" } },
    effects: {
      chat: {
        name: "chat",
        cap: "",
        stream: true,
        invoke: async () => ({ kind: "ok", value: null }),
      },
    },
    init: [{ effect: "chat", args: [] }],
    reducers: (["item", "ok", "err"] as const).map((outcome) => ({
      name: `on-${outcome}`,
      event: { kind: "effect", effect: "chat", outcome },
      apply: (live, { $1 }) => ({ slots: { got: `${live.got}[${outcome} ${$1}]` }, emits: [] }),
    })),
    root: () => ({ kind: "column", children: [] }),
  });

async function runs(
  script: NonNullable<Scenario["effects"]>[string][number],
  ...got: string[]
): Promise<void> {
  const steps = got.map((state, i) => ({
    do: { wait: i === 0 ? 0 : 500 },
    expect: { state: { got: state } },
  }));
  const report = await runScenario(chatting(), freshRoot(), { effects: { chat: [script] }, steps });
  expect(report.steps.flatMap((s) => s.failures)).toEqual([]);
}

it("hands over the items, and then the end", () =>
  runs(
    { items: [{ value: "Hel" }, { value: "lo" }], outcome: "err", value: "lost" },
    "[item Hel][item lo][err lost]",
  ));

it("waits before an item and before the end", () =>
  runs(
    { items: [{ value: "Hel" }, { value: "lo", after: 250 }], outcome: "ok", after: 500 },
    "[item Hel]",
    "[item Hel][item lo]",
    "[item Hel][item lo][ok null]",
  ));

it("leaves the stream open with no outcome", () =>
  runs({ items: [{ value: "Hel" }] }, "[item Hel]", "[item Hel]"));
