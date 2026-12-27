import type { EpisodeLogEntry } from "@kumikijs/runtime";
import { _stdlib, _stdlibTest } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { replayableApp } from "./helpers/episode-apps.ts";

type ReducerTestInput = Parameters<typeof _stdlib.runReducerTest>[0];
type Emit = { effect: string; args: unknown[] };

/** A slot value holding `NaN`, shared by the given slots and what a reducer writes. */
const held = { k: Number.NaN };

const reducerTest = (over: Partial<ReducerTestInput>) =>
  _stdlib.runReducerTest({
    name: "t",
    target: "r",
    slotMetas: {},
    givenSlots: {},
    result: { slots: {}, emits: [] },
    panic: null,
    expect: { kind: "state", slots: {}, effects: [] },
    ...over,
  });

const produced = (slots: Record<string, unknown>, emits: Emit[] = []) => ({ slots, emits });

const expected = (
  slots: Record<string, unknown>,
  effects: { effect: string; args: unknown[]; argsSpecified: boolean }[] = [],
): ReducerTestInput["expect"] => ({ kind: "state", slots, effects });

const persistOf = (arg: unknown) => ({ effect: "persist", args: [arg], argsSpecified: true });

describe("a reducer-test takes NaN as the same as NaN", () => {
  it.each<[string, Partial<ReducerTestInput>, boolean]>([
    [
      "an effect argument <slots.s> over the emit of a slot holding NaN",
      {
        givenSlots: { s: held, count: 0 },
        result: produced({ count: 1 }, [{ effect: "persist", args: [held] }]),
        expect: expected({ count: 1 }, [persistOf(_stdlib.wild("slot", "s"))]),
      },
      true,
    ],
    [
      "<slots.s> over the slot holding NaN, which the reducer left",
      {
        givenSlots: { s: held, count: 0 },
        result: produced({ count: 1 }),
        expect: expected({ count: 1, s: _stdlib.wild("slot", "s") }),
      },
      true,
    ],
    [
      "<slots.s> over a slot copied from it",
      {
        givenSlots: { s: held, t: { k: 0 } },
        result: produced({ t: held }),
        expect: expected({ t: _stdlib.wild("slot", "s") }),
      },
      true,
    ],
    [
      "the slot's own value over a slot copied from it",
      {
        givenSlots: { s: held, t: { k: 0 } },
        result: produced({ t: held }),
        expect: expected({ t: held }),
      },
      true,
    ],
    [
      "a record holding NaN written anew",
      { result: produced({ s: { k: Number.NaN } }), expect: expected({ s: { k: Number.NaN } }) },
      true,
    ],
    [
      "a List and a variant holding NaN written anew",
      {
        result: produced({ xs: [1, Number.NaN], o: { _tag: "Some", _0: Number.NaN } }),
        expect: expected({ xs: [1, Number.NaN], o: { _tag: "Some", _0: Number.NaN } }),
      },
      true,
    ],
    [
      "a Float NaN",
      { result: produced({ f: Number.NaN }), expect: expected({ f: Number.NaN }) },
      true,
    ],
    ["-0 where 0 is expected", { result: produced({ f: -0 }), expect: expected({ f: 0 }) }, true],
    [
      "a record holding a number where one holding NaN is expected",
      { result: produced({ s: { k: 1 } }), expect: expected({ s: { k: Number.NaN } }) },
      false,
    ],
    [
      "0 where NaN is expected",
      { result: produced({ f: 0 }), expect: expected({ f: Number.NaN }) },
      false,
    ],
    [
      "<slots.s> over a slot holding a number where s holds NaN",
      {
        givenSlots: { s: held, t: { k: 1 } },
        result: produced({}),
        expect: expected({ t: _stdlib.wild("slot", "s") }),
      },
      false,
    ],
  ])("%s", (_, input, pass) => {
    expect(reducerTest(input).pass).toBe(pass);
  });
});

describe("a tile-test takes NaN as the same as NaN", () => {
  const radio = (value: unknown) => ({ kind: "radio", props: { group: "g", value } });

  it.each<[string, unknown, unknown, boolean]>([
    ["the value the tile renders, holding NaN", held, held, true],
    ["a record holding NaN built anew", { k: Number.NaN }, held, true],
    ["a record holding a number", { k: 1 }, held, false],
  ])("radio(value=…) expecting %s", (_, want, rendered, pass) => {
    const r = _stdlib.runTileTest({
      name: "t",
      expected: radio(want),
      actual: radio(rendered),
      panic: null,
    });
    expect(r.pass).toBe(pass);
  });
});

describe("an episode-test takes NaN as the same as NaN", () => {
  /** A click on `Inc` that bumps `count` and leaves `s`. */
  const incEpisode: EpisodeLogEntry = {
    id: "ep_1",
    trigger: { kind: "ui.click", target: "IncBtn" },
    status: "completed",
    steps: [
      {
        kind: "reducer",
        name: "inc",
        "slot-diffs": [{ name: "count", before: 0, after: 1 }],
        emits: [],
      },
    ],
  };

  const app = () =>
    replayableApp({
      slots: { s: { value: held }, count: { value: 0 } },
      reducers: [
        {
          name: "inc",
          event: { kind: "ui", ev: "click" },
          apply: (live) => ({ slots: { count: (live.count as number) + 1 }, emits: [] }),
        },
      ],
    });

  it.each<[string, "from-log" | Record<string, unknown>, boolean]>([
    ["slots-equal: from-log, which expects s at its initial value", "from-log", true],
    ["a record naming s holding NaN", { s: { k: Number.NaN }, count: 1 }, true],
    ["a record naming s holding a number", { s: { k: 1 }, count: 1 }, false],
  ])("%s", (_, slotsEqual, pass) => {
    const r = _stdlibTest.runEpisodeTest({
      name: "replay",
      app: app(),
      episodes: [incEpisode],
      mocks: {},
      expect: { slotsEqual },
    });
    expect(r.pass).toBe(pass);
  });
});
