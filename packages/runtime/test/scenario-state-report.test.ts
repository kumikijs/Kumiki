import { runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { bareApp, userTile } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

const bytes = (...b: number[]) => new Uint8Array(b);

/** The first step of a scenario that asserts `want` of the slot `v`, which holds `value`. */
async function stateStep(value: unknown, want: unknown) {
  const app = bareApp({ slots: { v: { value } }, root: () => userTile("A") });
  const report = await runScenario(app, freshRoot(), {
    steps: [{ expect: { state: { v: want } } }],
  });
  return report.steps[0];
}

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

  it("matches a Bytes as it did, by the bytes at its indexes", async () => {
    expect((await stateStep(bytes(1, 2), { 0: 1, 1: 2 }))?.failures).toEqual([]);
  });
});
