import type { AppShape } from "@kumikijs/runtime";
import { _stdlib, runScenario, smoke } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appOf, bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";

const PATTERN = "yyyy-MM-dd HH:mm";
const NO_INSTANT = "0NaN-NaN-NaN NaN:NaN";
const report = (shown: string, pattern = PATTERN): string =>
  `[kumiki] Time.format("${pattern}") was given ${shown}, which names no instant, so each field renders as NaN`;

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
    { value: undefined, shown: "undefined" },
    { value: null, shown: "null" },
    { value: "", shown: '""' },
    { value: "   ", shown: '"   "' },
    { value: "next tuesday", shown: '"next tuesday"' },
    { value: Number.POSITIVE_INFINITY, shown: "Infinity" },
    { value: Number.NEGATIVE_INFINITY, shown: "-Infinity" },
    { value: 8.64e15 + 1, shown: "8640000000000001" },
    { value: -8.64e15 - 1, shown: "-8640000000000001" },
    {
      value: new Date(Date.UTC(2026, 7, 14, 12)),
      shown: "a Date (2026-08-14T12:00:00.000Z)",
    },
    { value: new Date(Number.NaN), shown: "a Date (Invalid Date)" },
    { value: 1n, shown: "a bigint (1)" },
    {
      value: "0123456789".repeat(20),
      shown:
        '"01234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345...',
    },
  ])("reports $shown on console.error, naming it and the pattern", ({ value, shown }) => {
    const lines = captureConsole();
    expect(_stdlib.formatTime(value, PATTERN)).toBe(NO_INSTANT);
    expect(lines).toEqual([report(shown)]);
  });

  it("reports every call, the same value and pattern again included", () => {
    const lines = captureConsole();
    _stdlib.formatTime(undefined, "yyyy");
    _stdlib.formatTime(undefined, "yyyy");
    expect(lines).toEqual([report("undefined", "yyyy"), report("undefined", "yyyy")]);
  });

  it.each([
    0,
    new Date(2026, 7, 14, 21, 5).getTime(),
    -8.64e15,
    8.64e15,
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
  it("fails smoke", async () => {
    const app = appOf(() => ({
      kind: "text",
      text: `at: ${_stdlib.formatTime("next tuesday", PATTERN)}`,
    }));

    const result = await smoke(app, root, { settleMs: 0 });

    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.message)).toContainEqual(
      expect.stringContaining(report('"next tuesday"')),
    );
  });

  /** An app that formats `0` until its `arrive` reducer hands the page a value naming no instant. */
  function arrivingApp(): AppShape {
    let at: unknown = 0;
    let arrivals = 0;
    return bareApp({
      slots: { arrivals: { value: 0 } },
      reducers: [
        {
          name: "arrive",
          event: { kind: "ui", ev: "click" },
          apply: () => {
            at = undefined;
            arrivals++;
            return { slots: { arrivals }, emits: [] };
          },
        },
      ],
      root: () => ({ kind: "text", text: `at: ${_stdlib.formatTime(at, PATTERN)}` }),
    });
  }

  it("fails a scenario step that asks for no errors, as an unexpected error", async () => {
    const result = await runScenario(
      arrivingApp(),
      root,
      {
        steps: [
          { do: { dispatch: "arrive" }, expect: { noErrors: true, domIncludes: [NO_INSTANT] } },
        ],
      },
      { settleMs: 0 },
    );

    const [step] = result.steps;
    expect(step?.ok).toBe(false);
    expect(step?.errors).toEqual([report("undefined")]);
    expect(step?.expectedErrors).toEqual([]);
    expect(step?.failures).toEqual([`expected no errors but got: ${report("undefined")}`]);
  });

  it("passes a scenario step that expects the report, as an expected error", async () => {
    const result = await runScenario(
      arrivingApp(),
      root,
      { steps: [{ do: { dispatch: "arrive" }, expect: { errorIncludes: ["names no instant"] } }] },
      { settleMs: 0 },
    );

    const [step] = result.steps;
    expect(step?.ok).toBe(true);
    expect(step?.errors).toEqual([]);
    expect(step?.expectedErrors).toEqual([report("undefined")]);
    expect(step?.failures).toEqual([]);
  });
});
