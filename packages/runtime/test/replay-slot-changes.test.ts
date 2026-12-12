import type { EpisodeLogEntry, ReplayEvent } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { replayableApp, replayInto } from "./helpers/episode-apps.ts";

const held = { k: Number.NaN };

/** One `write` click, logged as the reducer step it made. */
const writeEpisode: EpisodeLogEntry = {
  id: "ep_1",
  trigger: { kind: "ui.click", target: "WriteBtn", ts: 1 },
  steps: [{ kind: "reducer", name: "write", "slot-diffs": [], emits: [], ts: 2 }],
  status: "completed",
};

describe("replay reports the slots a write changed", () => {
  it.each<{ label: string; before: unknown; after: (s: unknown) => unknown; changed: boolean }>([
    {
      label: "the value the slot holds, holding NaN",
      before: held,
      after: (s) => s,
      changed: false,
    },
    {
      label: "a record == to the one it holds",
      before: { k: 1 },
      after: () => ({ k: 1 }),
      changed: false,
    },
    { label: "another record", before: { k: 1 }, after: () => ({ k: 2 }), changed: true },
    {
      label: "a record holding NaN built anew",
      before: held,
      after: () => ({ k: Number.NaN }),
      changed: true,
    },
  ])("writing $label", ({ before, after, changed }) => {
    const app = replayableApp({
      slots: { s: { value: before } },
      reducers: [
        {
          name: "write",
          event: { kind: "ui", ev: "click" },
          apply: (slots) => ({ slots: { s: after(slots.s) }, emits: [] }),
        },
      ],
    });
    const events: ReplayEvent[] = [];
    replayInto(app, [writeEpisode], (ev) => {
      events.push(ev);
      return "continue";
    });
    const reducer = events.find((ev) => ev.kind === "reducer");
    expect(reducer).toMatchObject({ slotDiffs: changed ? [{ name: "s" }] : [] });
    expect(events.some((ev) => ev.kind === "signal-update")).toBe(changed);
  });
});
