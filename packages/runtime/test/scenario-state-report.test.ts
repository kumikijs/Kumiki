import { runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { bareApp, userTile } from "./helpers/app.ts";
import { bytes } from "./helpers/bytes.ts";
import { freshRoot } from "./helpers/dom.ts";

/** The first step of a scenario that asserts `want` of the slot `v`, which holds `value`. */
async function stateStep(value: unknown, want: unknown) {
  const app = bareApp({ slots: { v: { value } }, root: () => userTile("A") });
  const report = await runScenario(app, freshRoot(), {
    steps: [{ expect: { state: { v: want } } }],
  });
  return report.steps[0];
}

describe("a scenario's state line of the route", () => {
  const routed = async (state: Record<string, unknown>) => {
    const pages = [{ pattern: "/" }, { pattern: "/todos/:id" }].map((r) => ({
      ...r,
      tile: () => userTile("A"),
    }));
    const app = bareApp({ routes: pages });
    const report = await runScenario(app, freshRoot(), {
      steps: [{ do: { navigate: "/todos/42?tab=a#top" }, expect: { state } }],
    });
    return report.steps[0];
  };

  it("matches what the app is at", async () => {
    const step = await routed({
      "route.path": "/todos/42",
      "route.pattern": "/todos/:id",
      "route.params.id": "42",
      "route.query": { tab: "a" },
      "route.query-all.tab": ["a"],
      route: { hash: { _tag: "Some", _0: "top" } },
    });
    expect(step?.failures).toEqual([]);
    expect(step?.state).not.toHaveProperty("route");
  });

  it("says where the app is when it is elsewhere", async () => {
    expect((await routed({ "route.path": "/" }))?.failures).toEqual([
      'state route.path: expected "/", got "/todos/42"',
    ]);
  });
});

describe("a scenario's state line", () => {
  it.each<[string, unknown, unknown, string]>([
    [
      "a Bytes slot as its base64 text",
      bytes(1, 2),
      "qA==",
      'state v: expected "qA==", got "AQI="',
    ],
    [
      "a Bytes inside a record",
      { blob: bytes(1, 2) },
      { blob: "qA==" },
      'state v: expected {"blob":"qA=="}, got {"blob":"AQI="}',
    ],
    [
      "a non-finite Float slot as .show writes it",
      Number.NEGATIVE_INFINITY,
      0,
      "state v: expected 0, got -Infinity",
    ],
    ["NaN as NaN", Number.NaN, 1.5, "state v: expected 1.5, got NaN"],
  ])("writes %s", async (_case, value, want, line) => {
    expect((await stateStep(value, want))?.failures).toEqual([line]);
  });

  it.each<[string, unknown, unknown]>([
    ["a Bytes slot by its base64 text", bytes(1, 2), "AQI="],
    ["no bytes by the empty text", bytes(), ""],
    ["bytes that are not UTF-8 text by their base64", bytes(255, 0, 128), "/wCA"],
    ["a Bytes inside a record by its base64 text", { blob: bytes(1, 2) }, { blob: "AQI=" }],
    ["a Bytes by the bytes at its indexes", bytes(1, 2), { 0: 1, 1: 2 }],
  ])("matches %s", async (_case, value, want) => {
    expect((await stateStep(value, want))?.failures).toEqual([]);
  });

  it.each<[string, unknown, unknown]>([
    ["an empty Map by {}", {}, {}],
    ["an empty Set inside a record by {}", { tags: {}, n: 1 }, { tags: {} }],
    ["a Map by some of its entries", { a: 1, b: 2 }, { a: 1 }],
  ])("matches %s", async (_case, value, want) => {
    expect((await stateStep(value, want))?.failures).toEqual([]);
  });

  it.each<[string, unknown, unknown, string]>([
    ["a Map with an entry", { a: 1 }, {}, 'state v: expected {}, got {"a":1}'],
    [
      "a Map with an entry inside a record",
      { tags: { x: true }, n: 1 },
      { tags: {} },
      'state v: expected {"tags":{}}, got {"tags":{"x":true},"n":1}',
    ],
    ["a List with an item", [1], {}, "state v: expected {}, got [1]"],
    ["a value that is no object", 0, {}, "state v: expected {}, got 0"],
  ])("fails %s against {}", async (_case, value, want, line) => {
    expect((await stateStep(value, want))?.failures).toEqual([line]);
  });

  it.each<[string, unknown, unknown, string]>([
    ["the base64 of other bytes", bytes(1, 2), "AQ==", 'state v: expected "AQ==", got "AQI="'],
    ["the text the bytes decode to", bytes(104, 105), "hi", 'state v: expected "hi", got "aGk="'],
    [
      "other bytes at its indexes",
      bytes(1, 2),
      { 0: 1, 1: 3 },
      'state v: expected {"0":1,"1":3}, got "AQI="',
    ],
  ])("fails a Bytes slot against %s", async (_case, value, want, line) => {
    expect((await stateStep(value, want))?.failures).toEqual([line]);
  });
});
