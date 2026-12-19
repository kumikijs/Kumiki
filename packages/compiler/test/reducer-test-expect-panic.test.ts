// A reducer-test's `expect` is an expression the generated test evaluates, and evaluating it can
// panic. That panic fails the test at `(expect)`, whatever the reducer did; one in `given` is still
// a throw in the test's body. The generated tests are run rather than read, because where each
// panic lands is the question.

import type { TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadTests, runTest } from "./helpers/module.ts";

const APP = `slot items : List(Int) = [1, 2]
slot at    : Int       = 0
slot shown : Text      = ""

reducer take on=ui.click(TakeBtn) do= shown := items[at].show

tile TakeBtn = button(text="Take") {id: "take"}
tile App = column(TakeBtn, text(shown))

app PanicInExpect
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** At 5 `take` panics, as `items` holds two; at 1 it writes "2". */
const AT = { panics: 5, writes: 1 } as const;
type Outcome = keyof typeof AT;

/** The `given` of a test of `take` at `at`, with `given.mocks` when `mocked`. */
const given = (at: number, mocked: boolean): string =>
  `{slots: {items: [1, 2], at: ${at}}, event: {type: ui.click, target: TakeBtn}${mocked ? ", mocks: {}" : ""}}`;

type Case = { name: string; given: string; expect: string };

const PANICKING_EXPECTS = [
  '{panic: panic("x")}',
  '{panic: "Index " + panic("x")}',
  '{slots: {shown: panic("x")}, effects: []}',
];

// Every panicking expectation, over a reducer that panics and one that does not, with and
// without `given.mocks`: the two run through different runners.
const PANICKING: (Case & { outcome: Outcome; mocked: boolean })[] = PANICKING_EXPECTS.flatMap(
  (ex, i) =>
    (["panics", "writes"] as const).flatMap((outcome) =>
      [false, true].map((mocked) => ({
        name: `expect-${i}-${outcome}${mocked ? "-mocked" : ""}`,
        given: given(AT[outcome], mocked),
        expect: ex,
        outcome,
        mocked,
      })),
    ),
);

// The same tests with expectations that evaluate, so the guard is seen to leave them alone.
const EVALUATING: (Case & { pass: boolean })[] = [false, true].flatMap((mocked) => [
  {
    name: `expects-the-panic${mocked ? "-mocked" : ""}`,
    given: given(AT.panics, mocked),
    expect: '{panic: "out of range"}',
    pass: true,
  },
  {
    name: `expects-the-write${mocked ? "-mocked" : ""}`,
    given: given(AT.writes, mocked),
    expect: '{slots: {shown: "2"}, effects: []}',
    pass: true,
  },
  {
    name: `expects-another-write${mocked ? "-mocked" : ""}`,
    given: given(AT.writes, mocked),
    expect: '{slots: {shown: "1"}, effects: []}',
    pass: false,
  },
]);

const GIVEN_PANICS: Case = {
  name: "given-panics",
  given: "{slots: {items: [1, 2], at: [0][1]}, event: {type: ui.click, target: TakeBtn}}",
  expect: '{panic: "out of range"}',
};

const testOf = (c: Case): string => `
test ${c.name} =
    reducer-test take
        given  = ${c.given}
        expect = ${c.expect}`;

const SRC = APP + [...PANICKING, ...EVALUATING, GIVEN_PANICS].map(testOf).join("");

describe("a reducer-test whose expect panics", () => {
  const testsP = loadTests(SRC, "reducer-test-expect-panic");
  const run = async (name: string): Promise<TestResult> => runTest(await testsP, name);

  it.each(
    PANICKING.map((c) => [c.expect, c.outcome, c.mocked ? "with" : "without", c.name] as const),
  )("fails at (expect) for %s when the reducer %s, %s mocks", async (_ex, _outcome, _mocks, name) => {
    expect(await run(name)).toEqual({
      name,
      pass: false,
      expected: "an expect that evaluates",
      actual: 'panic: "x"',
      diffAt: "(expect)",
    });
  });

  it.each(
    EVALUATING.map((c) => [c.name, c.pass] as const),
  )("leaves an expect that evaluates to be compared (%s)", async (name, pass) => {
    const r = await run(name);
    expect({ pass: r.pass, diffAt: r.diffAt }).toEqual(
      pass ? { pass, diffAt: undefined } : { pass, diffAt: "slots.shown" },
    );
  });

  it("leaves a panic in the test's own `given` thrown", async () => {
    await expect(run(GIVEN_PANICS.name)).rejects.toThrow(
      "Index 1 is out of range for a List of length 1",
    );
  });
});
