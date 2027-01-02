import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { feature, regression } from "@kumikijs/examples";
import { KumikiPanic, type TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { failureLines, runOne, runTests, runTestsSource } from "../src/smoke.ts";
import { atomicWriteFileSync } from "../src/write-lock.ts";
import { CHILD_TIMEOUT_MS, runCli, SPAWN, spawnCli, spawns, waitFor } from "./helpers/cli.ts";
import { defined } from "./helpers/defined.ts";
import { APP_A, seed } from "./helpers/files.ts";

const TESTS = feature("93-tests");

describe("kumiki test", () => {
  it("runs reducer-test + tile-test definitions with per-test timings", SPAWN, () => {
    const { stdout, code } = runCli(["test", TESTS]);
    expect(code).toBe(0);
    for (const name of [
      "counter-renders-count",
      "greeting-renders-input",
      "add-creates-item",
      "add-surfaces-persist-error",
      "greet-past-the-end-panics",
      "crash-says-what-panicked",
    ]) {
      expect(stdout).toContain(`PASS  ${name}`);
    }
    expect(stdout).toMatch(/PASS {2}inc-increments \(\d+ms\)/);
    expect(stdout).toContain("8/8 passed");
  });

  it("refuses a batch the app's refinement rejects", SPAWN, () => {
    const { stdout, stderr } = runCli(["test", feature("03-reducer-batch-atomicity")]);
    expect(stdout).toContain("PASS  bump-commits-whole");
    expect(stdout).toContain("PASS  bump-at-ceiling-changes-nothing");
    expect(stdout).toContain("2/2 passed");
    expect(stderr).toContain(
      '[kumiki] reducer "bump" was rejected: slot "count" cannot hold 4 (between(0, 3))',
    );
  });

  it("runs a reducer that reads the route slot", SPAWN, () => {
    const { stdout, code } = runCli(["test", feature("96-route-in-tests")]);
    expect(code).toBe(0);
    for (const name of [
      "route-defaults-to-empty",
      "seeded-route-drives-reducer",
      "partial-route-takes-defaults",
      "seeded-route-is-comparable",
      "wildcard-reads-the-route",
      "mocked-flow-sees-the-route",
      "replay-reads-the-route",
      "tile-reads-the-route",
    ]) {
      expect(stdout).toContain(`PASS  ${name}`);
    }
    expect(stdout).toMatch(/PASS {2}run-reducer-sees-route \(100 cases, \d+ms\)/);
    expect(stdout).toContain("9/9 passed");
  });

  it("runs a reducer-test whose given and expect name a variant called Time", SPAWN, () => {
    const { stdout, code } = runCli(["test", regression("primitive-named-variants")]);
    expect(code).toBe(0);
    expect(stdout).toContain("PASS  by-time-sets-the-time-variant");
    expect(stdout).toContain("PASS  by-size-leaves-the-time-variant");
    expect(stdout).toContain("2/2 passed");
  });

  it("filters by a name prefix", SPAWN, () => {
    const { stdout } = runCli(["test", TESTS, "inc-i*"]);
    expect(stdout).toContain("PASS  inc-increments");
    expect(stdout).toContain("1/1 passed");
    expect(stdout).not.toContain("dec-decrements");
  });

  it("--coverage reports reducer / effect / tile coverage", SPAWN, () => {
    const { stdout } = runCli(["test", TESTS, "--coverage"]);
    expect(stdout).toContain("coverage");
    expect(stdout).toMatch(/reducers {2}6\/6/);
    expect(stdout).toMatch(/tiles {5}2\/7/);
    expect(stdout).toContain("uncovered:");
  });

  it(
    "--coverage counts the reducer app.http names for a mocked failure, and what it emits",
    SPAWN,
    () => {
      const file = regression("coverage-counts-the-status-handler");
      const { stdout, code } = runCli(["test", file, "--coverage"]);
      expect(code).toBe(0);
      expect(stdout).toMatch(/^ {2}reducers {2}3\/3$/m);
      expect(stdout).toMatch(/^ {2}effects {3}2\/2$/m);
    },
  );

  it("runs a status handler on a mocked failure of an HttpError effect alone", async () => {
    const file = regression("status-handler-takes-only-http-errors");
    const { results, failed } = await runTests(file, undefined, ["telemetry.track"]);
    expect(results.map((r) => [r.name, r.pass])).toEqual([
      ["a-refusal-leaves-the-session", true],
      ["an-http-401-signs-out", true],
    ]);
    expect(failed).toBe(0);
  });
});

describe("kumiki test on a compile error", () => {
  const NOT_A_RECORD = `slot count : Int = 0
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="+", onClick=inc)
tile App = column(B, text(count.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test starts-at-41 =
    reducer-test inc
        given  = {slots: 41}
        expect = {slots: {count: 42}}
`;

  it("reports it with the file and the line and column `check` gives", spawns(2), () => {
    const file = seed(NOT_A_RECORD);
    const checked = runCli(["check", file]);
    expect(checked.code).toBe(1);
    const lines = checked.stderr.trim().split("\n");
    expect(lines).toEqual([
      "error E0713 test-shape-invalid at 8:26: `given.slots` must be a record, `{<slot>: …}`",
      "What a code means, and how to fix it: kumiki explain E0713",
    ]);

    const tested = runCli(["test", file]);
    expect(tested.code).toBe(1);
    expect(tested.stderr).toContain(file);
    for (const line of lines) expect(tested.stderr).toContain(line);
    expect(tested.stderr).toContain('in test "starts-at-41"');
  });

  it("prints the warnings `check` prints, before the errors", spawns(2), () => {
    const file = seed(`slot f : Text = ""
reducer recordFocus on=ui.focus(Card) do= f := "focused"
tile Card = box(text("hi"))
${NOT_A_RECORD}`);
    const checked = runCli(["check", file]);
    expect(checked.code).toBe(1);
    const lines = checked.stderr.trim().split("\n");
    expect(lines).toEqual([
      expect.stringMatching(/^warning W0212 /),
      expect.stringMatching(/^error E0713 test-shape-invalid at 11:26: /),
      "What a code means, and how to fix it: kumiki explain E0713",
    ]);

    const tested = runCli(["test", file]);
    expect(tested.code).toBe(1);
    const reported = tested.stderr.split("\n");
    const at = reported.findIndex((l) => l.includes(`compile failed (${file}):`));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(reported.slice(at + 1, at + 4)).toEqual([
      lines[0],
      `${lines[1]} (in test "starts-at-41")`,
      lines[2],
    ]);
  });

  it("names no test when the diagnostic is outside one", SPAWN, () => {
    const file = seed(
      NOT_A_RECORD.replace("text(count.show)", "text(nope)").replace(
        "{slots: 41}",
        "{slots: {count: 41}}",
      ),
    );
    const tested = runCli(["test", file]);
    expect(tested.code).toBe(1);
    expect(tested.stderr).toMatch(/error E0103 \S+ at 4:27: /);
    expect(tested.stderr).not.toContain("in test");
  });
});

const replaySource = (expectClause: string) => `slot count : Int = 0
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="+", onClick=inc)
tile App = column(B)
${APP_A}
test replay =
    episode-test
        load   = "log.jsonl"
        mocks  = {}
        expect = ${expectClause}
`;

describe("an episode-test whose log was never read", () => {
  it("fails, naming the test and the log, when the source is run without its path", async () => {
    const [result] = await runTestsSource(replaySource("{slots-equal: from-log}"));
    expect(result).toMatchObject({
      name: "replay",
      pass: false,
      diffAt: "load",
      expected: 'the episodes in "log.jsonl"',
      actual:
        "no episode log was read: compile was given no readEpisodeLog, so nothing was replayed",
    });
  });
});

/**
 * `kumiki test`'s first result on `source`, run beside a `log.jsonl` that holds `log`, with the
 * report's failure count.
 */
async function testOver(
  source: string,
  log: string,
): Promise<{ result: TestResult | undefined; failed: number }> {
  const file = seed(source);
  writeFileSync(join(dirname(file), "log.jsonl"), log);
  const { results, failed } = await runTests(file, undefined);
  return { result: results[0], failed };
}

describe("an episode-test whose log holds no episodes", () => {
  const REPLAY = replaySource("{slots-equal: from-log, no-panics: true, no-errors: true}");
  const EPISODE =
    '{"id":"ep_1","trigger":{"kind":"ui.click","target":"B"},"status":"completed","steps":[{"kind":"reducer","name":"inc","slot-diffs":[{"name":"count","before":0,"after":1}],"emits":[]}]}';

  it.each([
    ["an empty file", ""],
    ["blank lines only", "\n  \n\n"],
    ["an empty JSON array", "[]"],
  ])("fails, saying so, for %s", async (_, log) => {
    expect(await testOver(REPLAY, log)).toMatchObject({
      result: {
        name: "replay",
        pass: false,
        diffAt: "load",
        expected: "at least one episode in the log",
        actual: "the log holds no episodes, so nothing was replayed",
      },
      failed: 1,
    });
  });

  it("passes once the log holds the episode the slots came from", async () => {
    expect(await testOver(REPLAY, `${EPISODE}\n`)).toMatchObject({
      result: { name: "replay", pass: true },
      failed: 0,
    });
  });
});

describe("an episode-test whose log lacks the result its entry reducer ran on", () => {
  const BOOTSTRAP = `slot n : Int = 0
effect load cap=storage.read
            in=Text
            out=Result(Option(Int), Text)
            map-request={key: $1}
reducer loaded on=load.ok($v, _) do= n := $v.get-or(0)
tile App = column(heading("n = " + n.show))
app EntryResultGap
    caps   = [storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = [load("n")]
test bootstrap-without-its-result =
    episode-test
        load   = "log.jsonl"
        mocks  = {}
        expect = {slots-equal: from-log, no-panics: true, no-errors: true}
`;
  /** A log of one `ssr.hydrate` bootstrap whose entry is `loaded`, after `steps`. */
  const episode = (steps: object[]): string =>
    `${JSON.stringify({
      id: "ep_0001",
      trigger: { kind: "ssr.hydrate", target: "/" },
      steps: [
        ...steps,
        {
          kind: "reducer",
          name: "loaded",
          "slot-diffs": [{ name: "n", before: 0, after: 5 }],
          emits: [],
        },
      ],
      status: "completed",
    })}\n`;

  it("fails, naming the episode and the reducer", async () => {
    expect(await testOver(BOOTSTRAP, episode([]))).toMatchObject({
      result: {
        name: "bootstrap-without-its-result",
        pass: false,
        diffAt: "episodes",
        expected: "a recorded result for every entry reducer",
        actual: "ep_0001: no recorded result for loaded",
      },
      failed: 1,
    });
  });

  it("passes once the log carries that result, replaying it into the slot", async () => {
    const result = [
      { kind: "effect-start", name: "load", args: ["n"] },
      { kind: "effect-end", name: "load", result: "ok", value: { _tag: "Some", _0: 5 } },
    ];
    expect(await testOver(BOOTSTRAP, episode(result))).toMatchObject({
      result: { name: "bootstrap-without-its-result", pass: true },
      failed: 0,
    });
  });
});

describe("an episode-test whose `from-log` mock finds no recorded result left", () => {
  const SAVE = (mock: string) => `slot n : Int = 0
effect save cap=storage.write
            in=Int
            out=Result(Unit, Text)
            map-request={key: "n", value: $1}
reducer start on=ui.click(Btn) do= emit save(n)
reducer saved on=save.ok(_, $n) do= n := $n
tile Btn = button(text="go", onClick=start)
tile App = column(heading("n = " + n.show), Btn)
app FromLogGap
    caps   = [storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []
test from-log-with-nothing-recorded =
    episode-test
        load   = "log.jsonl"
        mocks  = {save: ${mock}}
        expect = {no-panics: true, no-errors: true}
`;
  const episode = (steps: string): string =>
    `{"id":"ep_0001","trigger":{"kind":"ui.click","target":"Btn","payload":{}},"steps":[{"kind":"reducer","name":"start","slot-diffs":[],"emits":[{"effect":"save","args":[0]}]}${steps}],"status":"completed"}\n`;
  const RESULT =
    ',{"kind":"effect-start","name":"save","args":0},{"kind":"effect-end","name":"save","result":"ok","value":null}';
  // The run released the emit before it launched, as a replaced `debounce` timer does.
  const CANCELLED =
    ',{"kind":"effect-start","name":"save","args":0},{"kind":"effect-cancel","targetId":"save"}';

  it("fails, naming the episode and the effect", async () => {
    expect(await testOver(SAVE("from-log"), episode(""))).toMatchObject({
      result: {
        name: "from-log-with-nothing-recorded",
        pass: false,
        diffAt: "mocks",
        expected: "a recorded result for every emit a from-log mock answers",
        actual: "ep_0001: no recorded result left for save",
      },
      failed: 1,
    });
  });

  it.each([
    ["the log carries the result", "from-log", episode(RESULT)],
    ["the log carries the cancel that took the emit out", "from-log", episode(CANCELLED)],
    ["the mock is `ignore`", "ignore", episode("")],
  ])("passes when %s", async (_, mock, log) => {
    expect(await testOver(SAVE(mock), log)).toMatchObject({
      result: { name: "from-log-with-nothing-recorded", pass: true },
      failed: 0,
    });
  });
});

describe("a test whose body throws", () => {
  it.each<[string, unknown, string]>([
    [
      "a panic, as its message",
      new KumikiPanic("Index 3 is out of range for a List of length 1"),
      "Index 3 is out of range for a List of length 1",
    ],
    ["a panic with no message, as its kind", new KumikiPanic(""), "KumikiPanic"],
    [
      "any other error, with its kind",
      new TypeError("_s.runTileTest is not a function"),
      "TypeError: _s.runTileTest is not a function",
    ],
    ["a thrown value that is not an error, as JSON", { code: 1 }, '{"code":1}'],
  ])("fails alone, reporting %s", (_case, thrown, error) => {
    const run = (): TestResult => {
      throw thrown;
    };
    expect(runOne({ name: "t", kind: "reducer-test", run })).toEqual({
      name: "t",
      pass: false,
      error,
    });
  });
});

describe("a failing test's report", () => {
  const swap = (from: string, to: string, ratio: string) => `slot blob  : Bytes = ${from}
slot ratio : Float = 0.0
reducer swap on=ui.click(Swap)
    do= blob  := ${to}
        ratio := ${ratio}
tile Swap = button(text="swap", onClick=swap)
tile App = column(Swap)
${APP_A}
test swap-writes =
    reducer-test swap
        given  = {slots: {blob: ${from}}, event: {type: ui.click, target: Swap}}
        expect = {slots: {blob: ${from}, ratio: 1.0 / 0.0}, effects: []}
`;

  it.each<[string, string, string, string, string[]]>([
    [
      "writes a Bytes as its base64 text",
      "Bytes.from-bytes([168])",
      "Bytes.from-bytes([1, 2])",
      "1.0 / 0.0",
      [
        '  expected: slots={"blob":"qA==","ratio":Infinity} effects=[]',
        '  actual:   slots={"blob":"AQI=","ratio":Infinity} effects=[]',
        '  diff at:  slots.blob  "qA==" -> "AQI="',
      ],
    ],
    [
      "writes a non-finite Float as .show writes it",
      "Bytes.from-bytes([168])",
      "Bytes.from-bytes([168])",
      "-1.0 / 0.0",
      [
        '  expected: slots={"blob":"qA==","ratio":Infinity} effects=[]',
        '  actual:   slots={"blob":"qA==","ratio":-Infinity} effects=[]',
        "  diff at:  slots.ratio  Infinity -> -Infinity",
      ],
    ],
  ])("%s", async (_case, from, to, ratio, lines) => {
    const [result] = await runTestsSource(swap(from, to, ratio));
    const failed = defined(result, "the test's result");
    expect(failed.pass).toBe(false);
    expect(failureLines(failed)).toEqual(lines);
  });
});

describe("one file after another in one process", () => {
  const WITH_TEST = `slot count : Int = 0
reducer inc on=ui.click(IncBtn) do= count := count + 1
tile IncBtn = button(text="+1", onClick=inc)
tile App = column(heading("Count: " + count.show), IncBtn)
${APP_A}
test inc-increments =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 2}, effects: []}
`;
  const NO_TEST = WITH_TEST.slice(0, WITH_TEST.indexOf("\ntest "));

  it("reports neither the tests nor the coverage of the file run before", async () => {
    const first = await runTests(seed(WITH_TEST, "a.kumiki"), undefined, [], { coverage: true });
    expect(first.results.map((r) => `${r.name}:${r.pass}`)).toEqual(["inc-increments:false"]);
    expect(first.coverage?.reducers.used).toEqual(["inc"]);

    const second = await runTests(seed(NO_TEST, "b.kumiki"), undefined, [], { coverage: true });
    expect(second.results.map((r) => r.name)).toEqual([]);
    expect({ total: second.total, failed: second.failed }).toEqual({ total: 0, failed: 0 });
    expect(second.coverage).toEqual({
      reducers: { total: ["inc"], used: [] },
      tiles: { total: ["IncBtn", "App"], used: [] },
      effects: { total: [], used: [] },
    });
  });

  // Three waits of up to CHILD_TIMEOUT_MS each, and SPAWN's margin over one for the stop.
  it("runs again under --watch after each save that replaces the file", {
    timeout: 2 * CHILD_TIMEOUT_MS + SPAWN.timeout,
  }, async () => {
    const file = seed(WITH_TEST, "w.kumiki");
    const cli = spawnCli(["test", file, "--watch"]);
    const runs = (): number => cli.stdout.split(/no tests found|\d+\/\d+ passed/).length - 1;
    try {
      await waitFor(cli, () => cli.stdout.includes("watching for changes"), "the first run");
      for (const [n, source] of [NO_TEST, WITH_TEST].entries()) {
        atomicWriteFileSync(file, source);
        await waitFor(cli, () => runs() === n + 2, `the run after save ${n + 1}`);
      }
      expect(cli.stdout.slice(cli.stdout.indexOf("no tests found"))).toContain(
        "FAIL  inc-increments",
      );
    } finally {
      await cli.stop();
    }
  });

  // Two waits of up to CHILD_TIMEOUT_MS each, and SPAWN's margin over one for the stop.
  it("prints `no tests found` when --watch re-runs a file whose last test was deleted", {
    timeout: CHILD_TIMEOUT_MS + SPAWN.timeout,
  }, async () => {
    const file = seed(WITH_TEST, "w.kumiki");
    const cli = spawnCli(["test", file, "--watch"]);
    const CHANGED = "— change detected —";
    const rerun = (): string =>
      cli.stdout.includes(CHANGED) ? cli.stdout.slice(cli.stdout.indexOf(CHANGED)) : "";
    try {
      await waitFor(cli, () => cli.stdout.includes("watching for changes"), "the first run");
      expect(cli.stdout).toContain("FAIL  inc-increments");

      writeFileSync(file, NO_TEST);
      await waitFor(
        cli,
        () =>
          /no tests found|\d+\/\d+ passed/.test(rerun()) || cli.stderr.includes("test run failed"),
        "the re-run's report",
      );
      expect(rerun()).toContain("no tests found");
      expect(rerun()).not.toContain("inc-increments");
    } finally {
      await cli.stop();
    }
  });
});
