import { readFileSync } from "node:fs";
import { applyFixPlan, planFix } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { APP_A, seed } from "./helpers/files.ts";

const PROGRAM = `slot count : Int = 0
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="+1")
tile Greeting in=Text = heading("Hi, " + $1)
tile App = column(B, text(count.show))
fn double(n: Int) -> Int = n * 2
${APP_A}`;

const CLICK = "event: {type: ui.click, target: B}";

const reducerTest = (given: string, expected = "{slots: {count: 1}, effects: []}"): string =>
  `${PROGRAM}test counts =
    reducer-test inc
        given  = ${given}
        expect = ${expected}
`;

describe("kumiki fix on a test section no test kind has (E0714)", () => {
  it.each([
    {
      where: "a reducer-test's `given`",
      source: reducerTest(`{slot: {count: 0}, ${CLICK}}`),
      from: "{slot: ",
      to: "{slots: ",
    },
    {
      where: "a reducer-test's `expect`",
      source: reducerTest(`{slots: {count: 0}, ${CLICK}}`, "{slots: {count: 1}, efects: []}"),
      from: "efects: ",
      to: "effects: ",
    },
    {
      where: "a tile-test's `given`",
      source: `${PROGRAM}test greets =
    tile-test Greeting
        given  = {slot: {count: 0}, in: "Ada"}
        expect = heading("Hi, Ada")
`,
      from: "{slot: ",
      to: "{slots: ",
    },
    {
      where: "a property-test's `given`",
      source: `${PROGRAM}test doubles =
    property-test
        for-all = {n: Int}
        given = {slotz: {count: n}}
        invariant = double(n) == n * 2
`,
      from: "{slotz: ",
      to: "{slots: ",
    },
    {
      where: "an episode-test's `expect`",
      source: `${PROGRAM}test replays =
    episode-test
        load   = "log.jsonl"
        mocks  = {}
        expect = {slots-eq: from-log, no-panics: true}
`,
      from: "{slots-eq: ",
      to: "{slots-equal: ",
    },
  ])("renames the key of $where to the section its message suggests", ({ source, from, to }) => {
    const file = seed(source);
    const result = applyFixPlan(file, undefined);
    expect(result).toMatchObject({ applied: 1, remaining: [] });
    expect(readFileSync(file, "utf8")).toBe(source.replace(from, to));
  });

  it("renames every key it can in one run, whatever their lengths", () => {
    const file = seed(reducerTest(`{slot: {count: 0}, evnt: {type: ui.click, target: B}}`));
    expect(applyFixPlan(file, undefined)).toMatchObject({ applied: 2, remaining: [] });
    expect(readFileSync(file, "utf8")).toContain(`given  = {slots: {count: 0}, ${CLICK}}`);
  });

  it.each([
    { why: "no section is close", given: `{initial: {count: 0}, ${CLICK}}` },
    { why: "it is a section of the other clause", given: `{effects: [], ${CLICK}}` },
    {
      why: "the section is already written",
      given: `{slot: {count: 0}, slots: {count: 0}, ${CLICK}}`,
    },
  ])("leaves the key as written when $why", ({ given }) => {
    const source = reducerTest(given);
    const file = seed(source);
    expect(planFix(file, undefined).skipped.map((s) => [s.code, s.reason])).toEqual([
      ["E0714", "e0714-no-single-section"],
    ]);
    expect(applyFixPlan(file, undefined)).toMatchObject({ applied: 0, before: source });
    expect(readFileSync(file, "utf8")).toBe(source);
  });

  it("leaves the key as written when two sections are equally close", () => {
    const source = `${PROGRAM}test replays =
    episode-test
        load   = "log.jsonl"
        mocks  = {}
        expect = {slots-equal: from-log, no: true}
`;
    const file = seed(source);
    expect(applyFixPlan(file, undefined).applied).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(source);
  });

  it("writes nothing when the rename lets the checker find a new error in the section", () => {
    const source = reducerTest(`{slot: {conut: 0}, ${CLICK}}`);
    const file = seed(source);
    const result = applyFixPlan(file, undefined);
    expect(result.applied).toBe(0);
    expect(result.blocked).toMatchObject({ reason: "introduced", introduced: [{ code: "E0103" }] });
    expect(readFileSync(file, "utf8")).toBe(source);
  });
});
