import { readFileSync } from "node:fs";
import { applyFixPlan, fixFromTest, planFix, runFixFromTest } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { printed } from "./helpers/console.ts";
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

  it.each([
    { what: "an undeclared slot", given: `{slot: {conut: 0}, ${CLICK}}` },
    { what: "a value of another type", given: `{slot: {count: "a"}, ${CLICK}}` },
  ])("writes the other repairs when a rename would expose $what", ({ given }) => {
    const source = reducerTest(given).replace("text(count.show)", "text(conut.show)");
    const file = seed(source);
    const result = applyFixPlan(file, undefined);
    expect(result).toMatchObject({ applied: 1, remaining: [{ code: "E0714" }] });
    expect(result.written.map((p) => p.code)).toEqual(["E0103"]);
    expect(result.skipped.map((s) => s.reason)).toEqual(["e0714-section-has-errors"]);
    expect(readFileSync(file, "utf8")).toBe(source.replace("text(conut.show)", "text(count.show)"));
  });

  it("writes the renames that expose nothing beside one that does", () => {
    const source = `${reducerTest(`{slot: {conut: 0}, ${CLICK}}`)}
test greets =
    tile-test Greeting
        given  = {slot: {count: 0}, in: "Ada"}
        expect = heading("Hi, Ada")
`;
    const file = seed(source);
    expect(applyFixPlan(file, undefined)).toMatchObject({
      applied: 1,
      remaining: [{ code: "E0714" }],
    });
    expect(readFileSync(file, "utf8")).toBe(
      source.replace(`{slot: {count: 0}, in`, `{slots: {count: 0}, in`),
    );
  });
});

describe("kumiki fix --auto-patch on a test with a misspelled section", () => {
  const seeded = (start: number, expected: string): string =>
    reducerTest(`{slot: {count: ${start}}, ${CLICK}}`, expected);

  it("renames the section and leaves the reducer to another call when the test then fails", async () => {
    const source = seeded(41, "{slots: {count: 1}, effects: []}");
    const file = seed(source);
    const outcome = await runFixFromTest(file, "counts", true);
    expect(outcome).toMatchObject({
      ok: false,
      status: "test-changed",
      compileFixes: 1,
      failingTest: { name: "counts", pass: false },
    });
    expect(readFileSync(file, "utf8")).toBe(source.replace("{slot: ", "{slots: "));
  });

  it("says that the test ran with it for the first time, and what it got", async () => {
    const file = seed(seeded(41, "{slots: {count: 1}, effects: []}"));
    const { out } = await printed(() => fixFromTest(file, "counts", true));
    expect(out).toContain('a section of test "counts" was renamed');
    expect(out).toContain("42");
  });

  it("reports the test as passing when the rename was all it needed", async () => {
    const file = seed(seeded(41, "{slots: {count: 42}, effects: []}"));
    expect(await runFixFromTest(file, "counts", true)).toMatchObject({
      status: "already-pass",
      compileFixes: 1,
    });
  });

  it("still repairs the program for a test whose own sections it did not rename", async () => {
    const other = `
test greets =
    tile-test Greeting
        given  = {slot: {count: 0}, in: "Ada"}
        expect = heading("Hi, Ada")
`;
    const file = seed(
      reducerTest(`{slots: {count: 0}, ${CLICK}}`, "{slots: {count: 2}, effects: []}") + other,
    );
    expect(await runFixFromTest(file, "counts", true)).toMatchObject({
      status: "applied",
      compileFixes: 1,
    });
  });
});
