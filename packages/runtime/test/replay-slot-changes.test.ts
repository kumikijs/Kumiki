import type { EpisodeLogEntry, ReplayEvent } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { _stdlibCore } from "../src/stdlib.ts";
import { type ReplayableApp, replayableApp, replayInto } from "./helpers/episode-apps.ts";
import { picked } from "./helpers/files.ts";

const { mapInsert, bytesFromText } = _stdlibCore;

const held = { k: Number.NaN };
const nest = { a: { k: Number.NaN }, n: 1 };
const rows = [{ k: Number.NaN }, { k: 1 }];
const file = picked("aaa");

type Row = { label: string; before: unknown; after: (s: unknown) => unknown; changed: boolean };

const writes: Row[] = [
  { label: "the value the slot holds, holding NaN", before: held, after: (s) => s, changed: false },
  { label: "the NaN the slot holds", before: Number.NaN, after: (s) => s, changed: false },
  {
    label: "a record holding NaN built anew",
    before: held,
    after: () => ({ k: Number.NaN }),
    changed: false,
  },
  {
    label: "the field beside a NaN-holding part to what it holds",
    before: nest,
    after: (s) => ({ ...(s as typeof nest), n: 1 }),
    changed: false,
  },
  {
    label: "the List filtered to every element, one holding NaN",
    before: rows,
    after: (s) => (s as unknown[]).filter(() => true),
    changed: false,
  },
  {
    label: "a Map holding NaN as a value, built anew",
    before: mapInsert({}, "k", Number.NaN),
    after: () => mapInsert({}, "k", Number.NaN),
    changed: false,
  },
  {
    label: "a variant holding NaN, built anew",
    before: { _tag: "Some", _0: Number.NaN },
    after: () => ({ _tag: "Some", _0: Number.NaN }),
    changed: false,
  },
  {
    label: "a record == to the one it holds",
    before: { k: 1 },
    after: () => ({ k: 1 }),
    changed: false,
  },
  { label: "-0 over 0", before: 0, after: () => -0, changed: false },
  {
    label: "Bytes holding the bytes it holds",
    before: bytesFromText("ab"),
    after: () => bytesFromText("ab"),
    changed: false,
  },
  { label: "the picked File it holds", before: file, after: (s) => s, changed: false },
  { label: "another record", before: { k: 1 }, after: () => ({ k: 2 }), changed: true },
  {
    label: "a record holding NaN over one holding a number",
    before: { k: 1 },
    after: () => ({ k: Number.NaN }),
    changed: true,
  },
  { label: "a number over NaN", before: Number.NaN, after: () => 0, changed: true },
  {
    label: "a record with another key",
    before: { a: undefined },
    after: () => ({ b: undefined }),
    changed: true,
  },
  {
    label: "another picked File with the same name, size and type",
    before: file,
    after: () => picked("aaa"),
    changed: true,
  },
];

/** One `write` click, logged as the reducer step it made. */
const writeEpisode: EpisodeLogEntry = {
  id: "ep_1",
  trigger: { kind: "ui.click", target: "WriteBtn" },
  steps: [{ kind: "reducer", name: "write", "slot-diffs": [], emits: [], ts: 2 }],
  status: "completed",
};

/** One bind that wrote `value` at `path` of slot `s`. */
const bindEpisode = (value: unknown, path?: (string | number)[]): EpisodeLogEntry => ({
  id: "ep_1",
  trigger: { kind: "ui.input", target: "Field" },
  steps: [{ kind: "bind", slot: "s", ...(path ? { path } : {}), value, "slot-diffs": [] }],
  status: "completed",
});

/** The events of replaying `episode` over `app`. */
function replayed(app: ReplayableApp, episode: EpisodeLogEntry): ReplayEvent[] {
  const events: ReplayEvent[] = [];
  replayInto(app, [episode], (ev) => {
    events.push(ev);
    return "continue";
  });
  return events;
}

/** Each step kind that writes a slot, as the app and the episode that make it write `after`. */
const steps: [string, (before: unknown, after: (s: unknown) => unknown) => ReplayEvent[]][] = [
  [
    "reducer",
    (before, after) =>
      replayed(
        replayableApp({
          slots: { s: { value: before } },
          reducers: [
            {
              name: "write",
              event: { kind: "ui", ev: "click" },
              apply: (slots) => ({ slots: { s: after(slots.s) }, emits: [] }),
            },
          ],
        }),
        writeEpisode,
      ),
  ],
  [
    "bind",
    (before, after) =>
      replayed(replayableApp({ slots: { s: { value: before } } }), bindEpisode(after(before))),
  ],
];

describe.each(steps)("replay reports the slots a %s write changed", (kind, replay) => {
  it.each(writes)("writing $label", ({ before, after, changed }) => {
    const events = replay(before, after);
    expect(events.find((ev) => ev.kind === kind)).toMatchObject({
      slotDiffs: changed ? [{ name: "s" }] : [],
    });
    expect(events.some((ev) => ev.kind === "signal-update")).toBe(changed);
  });
});

describe("replay reports the slot a bind wrote through a path", () => {
  it.each([
    { value: 1, changed: false },
    { value: 2, changed: true },
  ])("beside a NaN-holding part, writing $value over 1", ({ value, changed }) => {
    const events = replayed(
      replayableApp({ slots: { s: { value: nest } } }),
      bindEpisode(value, ["n"]),
    );
    expect(events.find((ev) => ev.kind === "bind")).toMatchObject({
      slotDiffs: changed ? [{ name: "s" }] : [],
    });
    expect(events.some((ev) => ev.kind === "signal-update")).toBe(changed);
  });
});
