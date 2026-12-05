import type { AppShape } from "@kumikijs/runtime";
import { _stdlib, runScenario, smoke } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";

const PATTERN = "yyyy-MM-dd HH:mm";
const NO_INSTANT = "0NaN-NaN-NaN NaN:NaN";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

describe("Time.format given a value that names no instant", () => {
  it.each([
    { value: Number.NaN, shown: "NaN" },
    { value: undefined, shown: "undefined" },
    { value: null, shown: "null" },
    { value: "", shown: '""' },
    { value: "   ", shown: '"   "' },
    { value: "next tuesday", shown: '"next tuesday"' },
    { value: "1772877600000", shown: '"1772877600000"' },
    { value: "2026-02-30", shown: '"2026-02-30"' },
    { value: Number.POSITIVE_INFINITY, shown: "Infinity" },
    { value: 8.64e15 + 1, shown: "8640000000000001" },
  ])("reports $shown on console.error, naming it and the pattern", ({ value, shown }) => {
    const lines = captureConsole();
    expect(_stdlib.formatTime(value, PATTERN)).toBe(NO_INSTANT);
    expect(lines).toEqual([
      `[kumiki] Time.format("${PATTERN}") was given ${shown}, which names no instant, so each field renders as NaN`,
    ]);
  });

  it("reports each call", () => {
    const lines = captureConsole();
    _stdlib.formatTime(undefined, "yyyy");
    _stdlib.formatTime(undefined, "HH:mm");
    expect(lines).toEqual([
      '[kumiki] Time.format("yyyy") was given undefined, which names no instant, so each field renders as NaN',
      '[kumiki] Time.format("HH:mm") was given undefined, which names no instant, so each field renders as NaN',
    ]);
  });

  it.each([
    0,
    new Date(2026, 7, 14, 21, 5).getTime(),
    -8.64e15,
    "2026-08-14",
    "2026-08-14T21:05:09.250Z",
    " 2026-08-14T21:05\n",
  ])("reports nothing for %j, which names an instant", (value) => {
    const lines = captureConsole();
    expect(_stdlib.formatTime(value, PATTERN)).not.toContain("NaN");
    expect(lines).toEqual([]);
  });
});

describe("the verification tiers flag a Time that names no instant", () => {
  /** An app whose page formats a `Time` that came through as `missing`. */
  function formattingApp(missing: unknown): AppShape {
    return bareApp({
      root: () => ({ kind: "text", text: `at: ${_stdlib.formatTime(missing, PATTERN)}` }),
    });
  }

  it("fails smoke", async () => {
    const report = await smoke(formattingApp("next tuesday"), root, { settleMs: 0 });

    expect(report.ok).toBe(false);
    expect(report.issues.map((i) => i.message)).toContainEqual(
      expect.stringContaining(`[kumiki] Time.format("${PATTERN}") was given "next tuesday"`),
    );
  });

  /** An app that formats `0` until its `arrive` reducer hands the page `missing`, as a result can. */
  function arrivingApp(missing: unknown): AppShape {
    let at: unknown = 0;
    let arrivals = 0;
    return bareApp({
      slots: { arrivals: { value: 0 } },
      reducers: [
        {
          name: "arrive",
          event: { kind: "ui", ev: "click" },
          apply: () => {
            at = missing;
            arrivals++;
            return { slots: { arrivals }, emits: [] };
          },
        },
      ],
      root: () => ({ kind: "text", text: `at: ${_stdlib.formatTime(at, PATTERN)}` }),
    });
  }

  it.each([
    { asks: "no errors", expectation: { noErrors: true, domIncludes: [`at: ${NO_INSTANT}`] } },
    { asks: "the report", expectation: { errorIncludes: ["names no instant"] } },
  ])("tells a scenario step that asks for $asks", async ({ asks, expectation }) => {
    const report = await runScenario(
      arrivingApp(undefined),
      root,
      { steps: [{ do: { dispatch: "arrive" }, expect: expectation }] },
      { settleMs: 0 },
    );

    expect(report.steps.map((s) => s.ok)).toEqual([asks === "the report"]);
  });
});
