import { readFileSync, writeFileSync } from "node:fs";
import {
  fixFromTest,
  lockDef,
  planTestPatchExplained,
  replaceDef,
  runFixFromTest,
} from "@kumikijs/cli";
import type { TestResult } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { printed } from "./helpers/console.ts";
import { errorDiagnosticsOf } from "./helpers/diagnostics.ts";
import { seedLines } from "./helpers/files.ts";
import { asAgent } from "./helpers/op-log.ts";

const gateRunner = vi.hoisted(() => ({
  override: null as null | (() => Promise<TestResult[]>),
}));
vi.mock("../src/smoke.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/smoke.ts")>();
  return {
    ...actual,
    // The gate's run is the one of a source that is not what the file holds.
    runTestsThisTurn: (...run: Parameters<typeof actual.runTestsThisTurn>) => {
      const [source, , { sourcePath = "" }] = run;
      return gateRunner.override && source !== readFileSync(sourcePath, "utf8")
        ? gateRunner.override()
        : actual.runTestsThisTurn(...run);
    },
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The test wants 1 where the sum is 5; the only `5` is a refinement's bound, which 1 breaks. */
const PATCH_BREAKS_A_REFINEMENT = [
  "type Small = Int where between(2, 5)",
  "slot count : Int = 0",
  "slot pick : Small = 2",
  "reducer inc on=ui.click(Btn1) do= count := pick + 3",
  'tile Btn1 = button(text="+")',
  "tile App = column(Btn1)",
  "",
  "app A",
  "    caps   = []",
  '    routes = {"/" -> App, "/404" -> App}',
  "    init   = []",
  "test sets-one =",
  "    reducer-test inc",
  "        given  = {slots: {count: 0, pick: 2}, event: {type: ui.click, target: Btn1}}",
  "        expect = {slots: {count: 1}, effects: []}",
];

const APP_TAIL = [
  "tile App = column(Btn1)",
  "",
  "app A",
  "    caps   = []",
  '    routes = {"/" -> App, "/404" -> App}',
  "    init   = []",
];

const ADDS_TWO_TEST = [
  "test inc-adds-two =",
  "    reducer-test inc",
  "        given  = {slots: {count: 0}, event: {type: ui.click, target: Btn1}}",
  "        expect = {slots: {count: 2}, effects: []}",
];

/** The only whole token `1` outside the test is `step`'s body. */
const DIGIT_IN_IDENTIFIER = [
  "slot count : Int = 0",
  "fn step() -> Int = 1",
  "reducer inc on=ui.click(Btn1) do= count := count + step()",
  'tile Btn1 = button(text="+")',
  ...APP_TAIL,
  ...ADDS_TWO_TEST,
];

/** `10` holds a `1` and sits in the reducer the test targets. */
const DIGIT_IN_NUMBER = [
  "slot count : Int = 0",
  "fn step() -> Int = 1",
  "reducer inc on=ui.click(Btn1) do= count := if count > 10 then 0 else count + step()",
  'tile Btn1 = button(text="+")',
  ...APP_TAIL,
  ...ADDS_TWO_TEST,
];

/** `[1][3]` indexes past the end of a one-item list, so this test's body throws. */
const THROWING_TEST = [
  "test seed-panics =",
  "    reducer-test inc",
  "        given  = {slots: {count: [1][3]}, event: {type: ui.click, target: Btn1}}",
  "        expect = {slots: {count: 1}, effects: []}",
];
const THROWN = "Index 3 is out of range for a List of length 1";

/** Its `expect` panics with {@link THROWN}, so there is no expected value to patch toward. */
const PANICKING_EXPECT_TEST = [
  "test expect-panics =",
  "    reducer-test inc",
  "        given  = {slots: {count: 0}, event: {type: ui.click, target: Btn1}}",
  "        expect = {slots: {count: [1][3]}, effects: []}",
];

/** A failing reducer-test result on `slots.count`, for calling the planner directly. */
const failingLeaf = (actual: unknown, expected: unknown): TestResult => ({
  name: "t",
  pass: false,
  diffAt: "slots.count",
  leaf: { actual, expected },
});

const compiles = (src: string): boolean => errorDiagnosticsOf(src).length === 0;

describe("a behavioural candidate is a whole token", () => {
  it("never takes the digit inside an identifier", async () => {
    const file = seedLines(DIGIT_IN_IDENTIFIER);
    const outcome = await runFixFromTest(file, "inc-adds-two", true);

    const after = readFileSync(file, "utf8");
    expect(after).toContain("reducer inc on=ui.click(Btn1)");
    expect(after).toContain("fn step() -> Int = 2");
    expect(compiles(after)).toBe(true);
    expect(outcome.status).toBe("applied");
  });

  it("never takes the digit inside a larger number", async () => {
    const file = seedLines(DIGIT_IN_NUMBER);
    const outcome = await runFixFromTest(file, "inc-adds-two", true);

    const after = readFileSync(file, "utf8");
    expect(after).toContain("if count > 10 then");
    expect(after).toContain("fn step() -> Int = 2");
    expect(outcome.status).toBe("applied");
  });

  it("never takes a digit inside a comment", async () => {
    const file = seedLines([
      "slot count : Int = 0",
      "fn step() -> Int = 3 - 2",
      "# bump by 1",
      "reducer inc on=ui.click(Btn1) do= count := count + step()",
      'tile Btn1 = button(text="+")',
      ...APP_TAIL,
      ...ADDS_TWO_TEST,
    ]);
    const before = readFileSync(file, "utf8");
    const outcome = await runFixFromTest(file, "inc-adds-two", false);

    expect(outcome.status).toBe("no-patch");
    expect(readFileSync(file, "utf8")).toBe(before);
    const exact = planTestPatchExplained(before, failingLeaf(1, 2));
    expect(exact.patch).toBeNull();
    if (exact.patch === null) expect(exact.reason).toBe("no-scoped-literal-hit");
  });
});

describe("the whole-token rule, on the exact-literal planner alone", () => {
  it("takes `-1` written as a negative number, and not the `-1` inside `count-1`", () => {
    const source = ["slot count-1 : Int = 0", "slot base : Int = -1", ""].join("\n");
    const planned = planTestPatchExplained(source, failingLeaf(-1, 3));

    expect(planned.patch?.apply(source)).toBe(
      ["slot count-1 : Int = 0", "slot base : Int = 3", ""].join("\n"),
    );
  });

  it("takes `true` as a token, and not the `true` inside `is-true`", () => {
    const source = ["slot is-true : Bool = false", "slot flag : Bool = true", ""].join("\n");
    const planned = planTestPatchExplained(source, failingLeaf(true, false));

    expect(planned.patch?.apply(source)).toBe(
      ["slot is-true : Bool = false", "slot flag : Bool = false", ""].join("\n"),
    );
  });

  it("reports a source that does not lex as that, not as a missing literal", () => {
    const planned = planTestPatchExplained(
      'slot base : Int = 1\nslot s : Text = "open',
      failingLeaf(1, 2),
    );

    expect(planned.patch).toBeNull();
    if (planned.patch === null) expect(planned.reason).toBe("source-does-not-lex");
  });
});

describe("token offsets on a line with CRLF, tabs and non-ASCII text", () => {
  it("still repairs the literal", async () => {
    const file = seedLines([]);
    const src = [
      "slot count : Int = 0",
      'fn step() -> Int =\tif "ü🎌" == "é" then 5 else 1',
      "reducer inc on=ui.click(Btn1) do= count := count + step()",
      'tile Btn1 = button(text="🎌+")',
      ...APP_TAIL,
      ...ADDS_TWO_TEST,
      "",
    ].join("\r\n");
    writeFileSync(file, src);

    const outcome = await runFixFromTest(file, "inc-adds-two", true);

    expect(outcome.status).toBe("applied");
    expect(readFileSync(file, "utf8")).toBe(src.replace("else 1", "else 2"));
  });
});

/** The one whole token `1` the test runs is a bound it does not reach, whatever it is. */
const STILL_FAILS = [
  "slot count : Int = 0",
  "fn step() -> Int = if 1 > 5 then 9 else 3 - 2",
  "reducer inc on=ui.click(Btn1) do= count := count + step()",
  'tile Btn1 = button(text="+")',
  ...APP_TAIL,
  ...ADDS_TWO_TEST,
];

describe("the behavioural write is gated", () => {
  it("refuses a patch after which the named test still fails", async () => {
    const file = seedLines(STILL_FAILS);
    const before = readFileSync(file, "utf8");
    const outcome = await runFixFromTest(file, "inc-adds-two", true);

    expect(readFileSync(file, "utf8")).toBe(before);
    expect(outcome.status).toBe("test-blocked");
    expect(outcome.ok).toBe(false);
    if (outcome.status === "test-blocked") {
      expect(outcome.blocked.reason).toBe("still-fails");
      expect(outcome.patch.description).toContain("replace 1 with 2");
    }
  });

  it("reports a patch that does not compile as an outcome, and writes nothing", async () => {
    const file = seedLines(PATCH_BREAKS_A_REFINEMENT);
    const before = readFileSync(file, "utf8");
    const outcome = await runFixFromTest(file, "sets-one", true);

    expect(readFileSync(file, "utf8")).toBe(before);
    expect(outcome.status).toBe("test-blocked");
    if (outcome.status === "test-blocked" && outcome.blocked.reason === "introduced") {
      expect(outcome.blocked.introduced.map((e) => e.code)).toEqual(["E0804"]);
    } else {
      expect.unreachable(`expected an introduced refusal, got ${JSON.stringify(outcome)}`);
    }
  });

  it("prints the diagnostics the refused patch would have introduced, as `kumiki check` does", async () => {
    const file = seedLines(PATCH_BREAKS_A_REFINEMENT);

    const said = await printed(() => fixFromTest(file, "sets-one", true));

    expect(said.result.status).toBe("test-blocked");
    expect(said.lines.slice(-2)).toEqual([
      "  reason: introduced",
      "error E0804 refinement-args-invalid at 1:24: Refinement between(2, 1) has a lower bound above its upper bound, so no value satisfies it",
    ]);
  });

  it("refuses a patch that makes another passing test fail", async () => {
    const file = seedLines([
      'slot message : Text = ""',
      'reducer greet on=ui.click(Btn1) do= message := "world"',
      'tile Btn1 = button(text="+")',
      ...APP_TAIL,
      "test A =",
      "    reducer-test greet",
      '        given  = {slots: {message: ""}, event: {type: ui.click, target: Btn1}}',
      '        expect = {slots: {message: "planet"}, effects: []}',
      "test B =",
      "    reducer-test greet",
      '        given  = {slots: {message: ""}, event: {type: ui.click, target: Btn1}}',
      '        expect = {slots: {message: "world"}, effects: []}',
    ]);
    const before = readFileSync(file, "utf8");
    const outcome = await runFixFromTest(file, "A", true);

    expect(readFileSync(file, "utf8")).toBe(before);
    expect(outcome.status).toBe("test-blocked");
    if (outcome.status === "test-blocked") {
      expect(outcome.blocked).toEqual({
        reason: "regressed",
        regressed: ["B"],
        failingTests: [
          expect.objectContaining({
            name: "B",
            pass: false,
            diffAt: "slots.message",
            leaf: { expected: "world", actual: "planet" },
          }),
        ],
      });
    }
  });

  it("says the patch was refused and the file left unchanged", async () => {
    const file = seedLines(STILL_FAILS);
    const { lines } = await printed(() => fixFromTest(file, "inc-adds-two", true));

    const out = lines.join("\n");
    expect(out).toContain('refused fix for "inc-adds-two" — file left unchanged');
    expect(out).toContain("reason: still-fails");
    expect(out).toMatch(/diff at: {2}slots\.count {2}\S+ -> \S+/);
    expect(out).not.toContain("applied fix");
  });
});

describe("a refusal after the compile tier wrote", () => {
  const TYPO_THEN_STILL_FAILS = STILL_FAILS.map((l) =>
    l.startsWith("reducer inc") ? l.replace("step()", "stpe()") : l,
  );

  it("keeps the compile fix and does not write the behavioural patch", async () => {
    // Pins the outcome, which was already right; the message is the next test.
    const file = seedLines(TYPO_THEN_STILL_FAILS);
    const outcome = await runFixFromTest(file, "inc-adds-two", true);

    expect(outcome.status).toBe("test-blocked");
    if (outcome.status === "test-blocked") {
      expect(outcome.compileFixes).toBe(1);
      expect(outcome.blocked.reason).toBe("still-fails");
    }
    expect(readFileSync(file, "utf8")).toBe(`${STILL_FAILS.join("\n")}\n`);
  });

  it("says the behavioural patch was not written, not that the file is unchanged", async () => {
    const file = seedLines(TYPO_THEN_STILL_FAILS);
    const { lines } = await printed(() => fixFromTest(file, "inc-adds-two", true));

    const out = lines.join("\n");
    expect(out).toContain("applied 1 compile fix(es)");
    expect(out).toContain(
      'refused fix for "inc-adds-two" — behavioural patch not written (compile fixes kept)',
    );
    expect(out).not.toContain("file left unchanged");
  });
});

describe("the gate judges only tests that passed before", () => {
  it("writes the patch while another test that already failed keeps failing", async () => {
    const file = seedLines([
      ...DIGIT_IN_IDENTIFIER,
      "test wants-seven =",
      "    reducer-test inc",
      "        given  = {slots: {count: 0}, event: {type: ui.click, target: Btn1}}",
      "        expect = {slots: {count: 7}, effects: []}",
    ]);
    const outcome = await runFixFromTest(file, "inc-adds-two", true);

    expect(outcome.status).toBe("applied");
    expect(readFileSync(file, "utf8")).toContain("fn step() -> Int = 2");
  });

  it("writes the patch when it also fixes another failing test", async () => {
    const file = seedLines([
      ...DIGIT_IN_IDENTIFIER,
      "test also-two =",
      "    reducer-test inc",
      "        given  = {slots: {count: 0}, event: {type: ui.click, target: Btn1}}",
      "        expect = {slots: {count: 2}, effects: []}",
    ]);
    const outcome = await runFixFromTest(file, "inc-adds-two", true);

    expect(outcome.status).toBe("applied");
    expect(readFileSync(file, "utf8")).toContain("fn step() -> Int = 2");
  });
});

describe("a test whose expect panics", () => {
  it("is a failing test at (expect), with no patch planned from it", async () => {
    const file = seedLines([...DIGIT_IN_IDENTIFIER, ...PANICKING_EXPECT_TEST]);
    const { result: outcome, lines } = await printed(() =>
      fixFromTest(file, "expect-panics", false),
    );

    expect(outcome.status).toBe("no-patch");
    if (outcome.status === "no-patch") expect(outcome.reason).toBe("expect-panicked");
    expect(lines.join("\n")).toContain(
      [
        '(no auto-patch available) for failing test "expect-panics":',
        "  expected: an expect that evaluates",
        `  actual:   panic: "${THROWN}"`,
        "  diff at:  (expect)",
        "  reason: expect-panicked",
      ].join("\n"),
    );
  });
});

describe("a test whose body throws", () => {
  it("is a failing test that says what it threw, with no patch planned from it", async () => {
    const file = seedLines([...DIGIT_IN_IDENTIFIER, ...THROWING_TEST]);
    const { result: outcome, lines } = await printed(() => fixFromTest(file, "seed-panics", false));

    expect(outcome.status).toBe("no-patch");
    if (outcome.status === "no-patch") {
      expect(outcome.failingTest?.error).toBe(THROWN);
      expect(outcome.reason).toBe("test-threw");
    }
    expect(lines.join("\n")).toContain(
      [
        '(no auto-patch available) for failing test "seed-panics":',
        `  error:    ${THROWN}`,
        "  reason: test-threw",
      ].join("\n"),
    );
  });

  it("does not keep another test in the file from being repaired", async () => {
    // `seed-panics` fails before the patch and after it, so the gate does not
    // count it against the patch.
    const file = seedLines([...DIGIT_IN_IDENTIFIER, ...THROWING_TEST]);
    const outcome = await runFixFromTest(file, "inc-adds-two", true);

    expect(outcome.status).toBe("applied");
    expect(readFileSync(file, "utf8")).toContain("fn step() -> Int = 2");
  });

  it("refuses a patch after which a test that passed throws, saying what it threw", async () => {
    // `step()` 1 picks the last of two items; the patch's 2 is past the end.
    const file = seedLines([
      ...DIGIT_IN_IDENTIFIER,
      "test step-picks =",
      "    reducer-test inc",
      "        given  = {slots: {count: [0, 1][step()]}, event: {type: ui.click, target: Btn1}}",
      "        expect = {slots: {count: 2}, effects: []}",
    ]);
    const before = readFileSync(file, "utf8");
    const thrown = "Index 2 is out of range for a List of length 2";

    const { result: outcome, lines } = await printed(() => fixFromTest(file, "inc-adds-two", true));

    expect(readFileSync(file, "utf8")).toBe(before);
    expect(outcome.status).toBe("test-blocked");
    if (outcome.status === "test-blocked") {
      expect(outcome.blocked).toEqual({
        reason: "regressed",
        regressed: ["step-picks"],
        failingTests: [{ name: "step-picks", pass: false, error: thrown, ms: expect.any(Number) }],
      });
    }
    expect(lines.join("\n")).toContain(
      ["  reason: regressed", "  would regress: step-picks", `    error:    ${thrown}`].join("\n"),
    );
  });
});

/** `runFixFromTest`, with the gate's run of the patched source answered by `override`. */
const withRunner = (override: () => Promise<TestResult[]>): typeof runFixFromTest => {
  gateRunner.override = override;
  return runFixFromTest;
};
afterEach(() => {
  gateRunner.override = null;
});

describe("the gate when the runner misbehaves on the patched source", () => {
  it("reports a runner that throws as test-runner-threw, with its message", async () => {
    const file = seedLines(DIGIT_IN_IDENTIFIER);
    const before = readFileSync(file, "utf8");
    const run = withRunner(async () => {
      throw new Error("the generated module threw");
    });

    const outcome = await run(file, "inc-adds-two", true);

    expect(outcome.status).toBe("test-blocked");
    if (outcome.status === "test-blocked") {
      expect(outcome.blocked).toEqual({
        reason: "test-runner-threw",
        message: "the generated module threw",
      });
    }
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("reports a named test with no result as named-test-missing, not as a throw", async () => {
    const file = seedLines(DIGIT_IN_IDENTIFIER);
    const before = readFileSync(file, "utf8");
    const run = withRunner(async () => []);

    const outcome = await run(file, "inc-adds-two", true);

    expect(outcome.status).toBe("test-blocked");
    if (outcome.status === "test-blocked") {
      expect(outcome.blocked).toEqual({ reason: "named-test-missing" });
    }
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("counts a test that passed before and has no result after as regressed", async () => {
    const file = seedLines([
      ...DIGIT_IN_IDENTIFIER,
      "test adds-one =",
      "    reducer-test inc",
      "        given  = {slots: {count: 0}, event: {type: ui.click, target: Btn1}}",
      "        expect = {slots: {count: 1}, effects: []}",
    ]);
    const before = readFileSync(file, "utf8");
    const run = withRunner(async () => [{ name: "inc-adds-two", pass: true }]);

    const outcome = await run(file, "inc-adds-two", true);

    expect(outcome.status).toBe("test-blocked");
    if (outcome.status === "test-blocked") {
      expect(outcome.blocked).toEqual({
        reason: "regressed",
        regressed: ["adds-one"],
        failingTests: [],
      });
    }
    expect(readFileSync(file, "utf8")).toBe(before);
  });
});

it("a repair given up while the gate runs it writes nothing", async () => {
  const file = seedLines(DIGIT_IN_IDENTIFIER);
  const before = readFileSync(file, "utf8");
  const abort = new AbortController();
  const reason = new Error("given up");
  const run = withRunner(async () => {
    abort.abort(reason);
    return [{ name: "inc-adds-two", pass: true }];
  });

  const outcome = run(file, "inc-adds-two", true, [], { signal: abort.signal });

  await expect(outcome).rejects.toBe(reason);
  expect(readFileSync(file, "utf8")).toBe(before);
});

describe("a dry run", () => {
  it("says of a patch the gate refuses that it is not one to write, and writes nothing", async () => {
    const file = seedLines(STILL_FAILS);
    const before = readFileSync(file, "utf8");
    const dry = await printed(() => fixFromTest(file, "inc-adds-two", false));
    const applied = await printed(() => fixFromTest(file, "inc-adds-two", true));

    expect(dry.result.status).toBe("test-blocked");
    expect(dry.lines).toEqual(applied.lines);
    expect(dry.out).toContain("replace 1 with 2 at 2:23");
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("says that the test passes with the patch, and where the patch is", async () => {
    const { result, lines } = await printed(() =>
      fixFromTest(seedLines(DIGIT_IN_IDENTIFIER), "inc-adds-two", false),
    );

    expect(result.status).toBe("proposed");
    expect(lines).toEqual([
      'proposed fix for "inc-adds-two", with which it passes (dry-run):',
      "  replace 1 with 2 at 2:20 in fn.step",
    ]);
  });
});

describe("a literal that equals the wrong value", () => {
  const wantsThree = (...defs: string[]): string[] => [
    "slot count : Int = 0",
    "slot far : Bool = false",
    'tile Btn1 = button(text="+")',
    ...defs,
    ...APP_TAIL,
    "test adds-two =",
    "    reducer-test inc",
    "        given  = {slots: {count: 1}, event: {type: ui.click, target: Btn1}}",
    "        expect = {slots: {count: 3}, effects: []}",
  ];
  const INC = "reducer inc on=ui.click(Btn1) do= count := count + 1";

  it("is left alone in a definition the test does not run", async () => {
    const file = seedLines(wantsThree("slot unit : Int = 2", INC));
    const before = readFileSync(file, "utf8");

    const outcome = await runFixFromTest(file, "adds-two", true);

    expect(outcome).toMatchObject({ status: "applied", patch: { changes: [{ line: 5 }] } });
    expect(readFileSync(file, "utf8")).toBe(before.replace("count + 1", "count + 2"));
  });

  it("gives way to the next repair where changing it does not make the test pass", async () => {
    const file = seedLines(wantsThree("fn big() -> Bool = 2 > 9", `${INC}; far := big()`));
    const before = readFileSync(file, "utf8");

    const outcome = await runFixFromTest(file, "adds-two", true);

    expect(outcome.status).toBe("applied");
    expect(readFileSync(file, "utf8")).toBe(before.replace("count + 1", "count + 2"));
  });

  it("is found in what a definition the test is of refers to, however far", async () => {
    const file = seedLines(
      wantsThree(
        "fn step() -> Int = unit()",
        "fn unit() -> Int = 2 - 1",
        "reducer inc on=ui.click(Btn1) do= count := count + step()",
      ),
    );
    const before = readFileSync(file, "utf8");

    const outcome = await runFixFromTest(file, "adds-two", true);

    expect(outcome.status).toBe("applied");
    expect(readFileSync(file, "utf8")).toBe(before.replace("2 - 1", "3 - 1"));
  });

  it("names each repair that was tried when none of them does", async () => {
    const file = seedLines(
      wantsThree(
        "fn big() -> Bool = 2 > 9",
        "fn small() -> Bool = big() && 2 > 1",
        `${INC}; far := small()`,
      ).map((l) => l.replace("count: 3}", "count: 1}")),
    );

    const { result, out } = await printed(() => fixFromTest(file, "adds-two", false));

    expect(result.status).toBe("test-blocked");
    expect(out.split("\n").filter((l) => /replace|reason/.test(l))).toEqual([
      "  replace 2 with 1 at 5:31 in fn.small",
      "  reason: still-fails",
      "  replace 2 with 1 at 4:20 in fn.big",
      "  reason: still-fails",
    ]);
  });
});

describe("a file edited while the gate runs", () => {
  it("is not overwritten: the patch planned on the old file is not written", async () => {
    const file = seedLines(DIGIT_IN_IDENTIFIER);
    lockDef(file, "agent:a", "tile.*");
    asAgent("agent:b");
    // While the gate runs agent:b's patch of `fn.step`, agent:a edits the tile it holds.
    let owners = "";
    const run = withRunner(async () => {
      asAgent("agent:a");
      replaceDef(file, "tile.Btn1", 'button(text="plus")');
      owners = readFileSync(file, "utf8");
      asAgent("agent:b");
      return [{ name: "inc-adds-two", pass: true }];
    });

    const outcome = await run(file, "inc-adds-two", true);

    expect(outcome).toMatchObject({
      ok: false,
      status: "write-failed",
      phase: "test",
      writeError: `${file} changed since the repair was planned; nothing was written. Run fix again.`,
    });
    expect(owners).toContain('text="plus"');
    expect(readFileSync(file, "utf8")).toBe(owners);
  });
});
