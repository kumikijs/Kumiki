import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN, spawns } from "./helpers/cli.ts";
import { warningLinesOf } from "./helpers/diagnostics.ts";
import { tempDir } from "./helpers/files.ts";
import {
  CLEAN,
  WARN_ONLY,
  WITH_PANICKING_EXPECT,
  WITH_RENDER_PANIC,
  WITH_TESTS,
  WITH_THROWING_TEST,
  write,
} from "./helpers/sources.ts";

describe("kumiki test", () => {
  it("fails when the filter matches nothing", SPAWN, () => {
    const { stderr, code } = runCli(["test", write("test-filter.kumiki", WITH_TESTS), "nope*"]);
    expect(stderr).toContain('no tests match "nope*"');
    expect(code).toBe(1);
  });

  it("succeeds when a file simply has no tests", SPAWN, () => {
    // No filter, so nothing was asked for and nothing is missing.
    const { stdout, code } = runCli(["test", write("test-none.kumiki", CLEAN)]);
    expect(stdout).toContain("no tests found");
    expect(code).toBe(0);
  });

  it("fails a test whose body throws on its own, and still runs the rest", SPAWN, () => {
    // The throwing test comes first, so the passing one after it only reports
    // if the run goes on past the throw.
    const { stdout, code } = runCli(["test", write("test-throws.kumiki", WITH_THROWING_TEST)]);
    expect(stdout).toMatch(
      /^FAIL {2}seed-panics \(\d+ms\)\n {2}error: {4}Index 3 is out of range for a List of length 1$/m,
    );
    expect(stdout).toMatch(/^PASS {2}inc-works \(\d+ms\)$/m);
    expect(stdout).toContain("1/2 passed");
    expect(code).toBe(1);
  });

  it("reports a tile that panics as it renders as its test's unexpected panic", SPAWN, () => {
    // Nothing under the diff line, so the panic reads as the tile's and not as a throw in the
    // test's body.
    const { stdout, code } = runCli(["test", write("test-render-panic.kumiki", WITH_RENDER_PANIC)]);
    expect(stdout).toMatch(
      new RegExp(
        [
          "^FAIL {2}first-shows \\(\\d+ms\\)",
          ' {2}expected: heading\\("First: 1"\\)',
          ' {2}actual: {3}panic: "Index 0 is out of range for a List of length 0"',
          " {2}diff at: {2}\\(unexpected panic\\)",
          "PASS {2}inc-works \\(\\d+ms\\)$",
        ].join("\n"),
        "m",
      ),
    );
    expect(stdout).toContain("1/2 passed");
    expect(code).toBe(1);
  });

  it(
    "reports an expect that panics as its test's failure at (expect), not as a throw",
    SPAWN,
    () => {
      const { stdout, code } = runCli([
        "test",
        write("test-expect-panics.kumiki", WITH_PANICKING_EXPECT),
      ]);
      expect(stdout).toMatch(
        new RegExp(
          [
            "^FAIL {2}expect-panics \\(\\d+ms\\)",
            " {2}expected: an expect that evaluates",
            ' {2}actual: {3}panic: "Index 3 is out of range for a List of length 1"',
            " {2}diff at: {2}\\(expect\\)",
            "PASS {2}inc-works \\(\\d+ms\\)$",
          ].join("\n"),
          "m",
        ),
      );
      expect(stdout).toContain("1/2 passed");
      expect(code).toBe(1);
    },
  );
});

describe("kumiki run", () => {
  it("names the scenario file when it does not exist", SPAWN, () => {
    const missing = join(tempDir(), "no-scenario.json");
    const { stderr, code } = runCli(["run", write("run-a.kumiki", CLEAN), missing]);
    expect(stderr).toContain(missing);
    expect(code).toBe(1);
  });

  it("names the scenario file when it is a directory", SPAWN, () => {
    const dir = tempDir();
    const { stderr, code } = runCli(["run", write("run-b.kumiki", CLEAN), dir]);
    expect(stderr).toContain(dir);
    expect(code).toBe(1);
  });

  it("names the scenario file when the JSON is malformed", SPAWN, () => {
    const bad = write("bad.json", "{ not json");
    const { stderr, code } = runCli(["run", write("run-c.kumiki", CLEAN), bad]);
    expect(stderr).toContain(bad);
    expect(code).toBe(1);
  });

  it("names the scenario file when it is not an object", SPAWN, () => {
    const bad = write("list.json", "[]");
    const { stderr, code } = runCli(["run", write("run-f.kumiki", CLEAN), bad]);
    expect(stderr).toContain(bad);
    expect(code).toBe(1);
  });

  it("names everything wrong with a scenario at once", SPAWN, () => {
    const bad = write(
      "misspelt.json",
      JSON.stringify({
        steps: [{}, "click", { doo: { click: "#a" } }, { expect: { noErrors: false } }],
        effects: { sav: [{ outcome: "err" }] },
      }),
    );
    const { stdout, code } = runCli(["run", write("run-g.kumiki", CLEAN), bad]);
    for (const at of ["steps[0]", "steps[1]", '"doo"', '"noErrors"', '"sav"']) {
      expect(stdout).toContain(at);
    }
    expect(stdout).toContain("scenario FAILED");
    expect(code).toBe(1);
  });

  it("says what a scenario document must contain", SPAWN, () => {
    const empty = write("empty.json", "{}");
    const { stdout, code } = runCli(["run", write("run-d.kumiki", CLEAN), empty]);
    expect(stdout).toContain('needs a "steps" array');
    expect(code).toBe(1);
  });

  it("runs a well-formed scenario", SPAWN, () => {
    const scenario = write("ok.json", JSON.stringify({ steps: [{ expect: { noErrors: true } }] }));
    const { stdout, code } = runCli(["run", write("run-e.kumiki", CLEAN), scenario]);
    expect(stdout).toContain("scenario passed");
    expect(code).toBe(0);
  });
});

describe("the verbs that fail on what the program does when it runs", () => {
  const PANICS = `slot count : Int = 0
reducer boom on=ui.click(BoomBtn) do= panic("boom")
tile BoomBtn = button(text="go", onClick=boom)
tile App = column(heading("Count: " + count.show), BoomBtn)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  it("smoke exits 1 when a file that compiles throws on interaction", SPAWN, () => {
    const { stderr, code } = runCli(["smoke", write("smoke-panics.kumiki", PANICS)]);
    expect(stderr).toContain("runtime smoke failed");
    expect(code).toBe(1);
  });

  it("smoke exits 0 when the app mounts and survives", SPAWN, () => {
    const { code } = runCli(["smoke", write("smoke-ok.kumiki", WITH_TESTS)]);
    expect(code).toBe(0);
  });

  it("run exits 1 when a step's assertion fails", SPAWN, () => {
    const scenario = write(
      "fails.json",
      JSON.stringify({ steps: [{ expect: { state: { count: 9 } } }] }),
    );
    const { stdout, code } = runCli(["run", write("run-fail.kumiki", CLEAN), scenario]);
    expect(stdout).toContain("scenario FAILED");
    expect(code).toBe(1);
  });

  it("run marks a step whose action could not run as FAIL, and says why", SPAWN, () => {
    // No `expect`: the failed action is the only thing that can fail this step.
    const scenario = write(
      "action-fault.json",
      JSON.stringify({ steps: [{ do: { click: "#typo" } }] }),
    );
    const { stdout, code } = runCli(["run", write("run-fault.kumiki", CLEAN), scenario]);
    expect(stdout).toContain("[FAIL] step 0: click #typo");
    expect(stdout).toContain("action failed: no element matching selector #typo");
    expect(stdout).toContain("scenario FAILED");
    expect(code).toBe(1);
  });

  it("test exits 1 when a test fails", spawns(2), () => {
    const failing = WITH_TESTS.replace(
      "expect = {slots: {count: 1}",
      "expect = {slots: {count: 7}",
    );
    const { stdout, code } = runCli(["test", write("test-fails.kumiki", failing)]);
    expect(stdout).toContain("FAIL");
    expect(code).toBe(1);
    expect(runCli(["test", write("test-passes.kumiki", WITH_TESTS)]).code).toBe(0);
  });

  it("fix --auto-patch exits 1 for a test name that does not exist", SPAWN, () => {
    const { code } = runCli([
      "fix",
      write("auto-missing.kumiki", WITH_TESTS),
      "--auto-patch",
      "no-such-test",
    ]);
    expect(code).toBe(1);
  });

  it("fix --auto-patch --apply exits 1 when the gate refuses the patch", SPAWN, () => {
    const src = `slot count : Int = 0
slot other : Int = 1
fn step() -> Int = if 1 > 5 then 9 else 3 - 2
reducer inc on=ui.click(Btn1) do= count := count + step()
tile Btn1 = button(text="+")
tile App = column(Btn1)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
test inc-adds-two =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: Btn1}}
        expect = {slots: {count: 2}, effects: []}
`;
    const file = write("auto-refused.kumiki", src);
    const { stdout, code } = runCli(["fix", file, "--auto-patch", "inc-adds-two", "--apply"]);
    expect(stdout).toContain('refused fix for "inc-adds-two"');
    expect(readFileSync(file, "utf8")).toBe(src);
    expect(code).toBe(1);
  });
});

describe("the warnings of the compile that smoke, run and test start with", () => {
  const WARN_WITH_TEST = (count: number): string => `${WARN_ONLY}test bump-works =
    reducer-test bump
        given  = {slots: {count: 0}, event: {type: ui.focus, target: Card}}
        expect = {slots: {count: ${count}}, effects: []}
`;

  /** WARN_ONLY's warning at the same line, and a click that panics. */
  const WARN_AND_PANIC = `slot count : Int = 0
reducer bump on=ui.focus(Card) do= count := count + 1
reducer boom on=ui.click(BoomBtn) do= panic("boom")
tile Card = box(heading("Count: " + count.show))
tile BoomBtn = button(text="go", onClick=boom)
tile App = column(Card, BoomBtn)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  /** A `fmt` with a placeholder it has no argument for, inside the test's `given`: W0214 there. */
  const WARN_IN_TEST = WITH_TESTS.replace(
    "given  = {slots: {count: 0}",
    'given  = {slots: {count: fmt("{0} {1}", 1).length}',
  ).replace("expect = {slots: {count: 1}", "expect = {slots: {count: 6}");

  // As `kumiki check` prints them, computed in-process: no line names its file.
  const warning = warningLinesOf(WARN_ONLY);
  const inTest = warningLinesOf(WARN_IN_TEST);

  it("each source warns once, where these cases assume", () => {
    expect(warning).toMatch(/^[^\n]*\bW0212 ui-event-tile-mismatch at 2:\d+: [^\n]+\n$/);
    expect(warningLinesOf(WARN_AND_PANIC)).toBe(warning);
    expect(warningLinesOf(WARN_WITH_TEST(1))).toBe(warning);
    expect(inTest).toMatch(/^[^\n]*\bW0214 [^\n]+ at 11:\d+: [^\n]+\n$/);
  });

  it.each([
    {
      verb: "smoke",
      args: (): string[] => [],
      stdout: "ok — mounted, rendered, 0 interaction(s) on 2 of 2 route(s), no runtime errors\n",
    },
    {
      verb: "run",
      args: (): string[] => [
        write("warned-run.json", JSON.stringify({ steps: [{ expect: { noErrors: true } }] })),
      ],
      stdout: "[ok] step 0\n\nscenario passed\n",
    },
  ])(
    "$verb prints them on stderr and its output as for a clean file",
    spawns(2),
    ({ verb, args, stdout }) => {
      const file = write(`warned-${verb}.kumiki`, WARN_ONLY);
      expect(runCli([verb, file, ...args()])).toMatchObject({ stdout, stderr: warning, code: 0 });
      const clean = write(`clean-${verb}.kumiki`, CLEAN);
      expect(runCli([verb, clean, ...args()])).toMatchObject({ stdout, stderr: "", code: 0 });
    },
  );

  it("test prints them on stderr and its report as for a clean file", spawns(2), () => {
    const warned = runCli(["test", write("warned-test.kumiki", WARN_WITH_TEST(1))]);
    expect(warned).toMatchObject({
      stdout: expect.stringMatching(/^PASS {2}bump-works \(\d+ms\)\n\n1\/1 passed\n$/),
      stderr: warning,
      code: 0,
    });
    const clean = runCli(["test", write("clean-test.kumiki", WITH_TESTS)]);
    expect(clean).toMatchObject({
      stdout: expect.stringMatching(/^PASS {2}inc-works \(\d+ms\)\n\n1\/1 passed\n$/),
      stderr: "",
      code: 0,
    });
  });

  it("smoke that fails prints them on stderr ahead of the failure", SPAWN, () => {
    const res = runCli(["smoke", write("warned-panics.kumiki", WARN_AND_PANIC)]);
    expect(res).toMatchObject({ stdout: "", code: 1 });
    expect(res.stderr.split("runtime smoke failed (")[0]).toBe(warning);
  });

  it.each([
    {
      verb: "run",
      source: WARN_ONLY,
      args: (): string[] => [
        write(
          "failing-run.json",
          JSON.stringify({ steps: [{ expect: { state: { count: 99 } } }] }),
        ),
      ],
      stdout: /\nscenario FAILED\n$/,
    },
    {
      verb: "test",
      source: WARN_WITH_TEST(7),
      args: (): string[] => [],
      stdout: /^FAIL {2}bump-works /,
    },
  ])("$verb that fails still prints them on stderr", SPAWN, ({ verb, source, args, stdout }) => {
    const res = runCli([verb, write(`failing-${verb}.kumiki`, source), ...args()]);
    expect(res).toMatchObject({ stdout: expect.stringMatching(stdout), stderr: warning, code: 1 });
  });

  it.each([
    { verb: "test", stdout: /^PASS {2}inc-works / },
    { verb: "smoke", stdout: /^ok — mounted, rendered, / },
  ])(
    "$verb names the test a warning sits in, as a failed compile does",
    SPAWN,
    ({ verb, stdout }) => {
      const res = runCli([verb, write(`in-test-${verb}.kumiki`, WARN_IN_TEST)]);
      expect(res).toMatchObject({
        stdout: expect.stringMatching(stdout),
        stderr: `${inTest.trimEnd()} (in test "inc-works")\n`,
        code: 0,
      });
    },
  );
});
