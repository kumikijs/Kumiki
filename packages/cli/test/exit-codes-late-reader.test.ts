import { createServer } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli, runCliReadLate, SPAWN } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";
import { CLEAN, write } from "./helpers/sources.ts";

// More output than the system holds for a reader that has not read any of it yet.
const WARNINGS = 2000;

/** A program that warns `WARNINGS` times, each reducer bound to an event `Card` cannot fire. */
const warned = (rest: string): string => {
  const reducers = Array.from(
    { length: WARNINGS },
    (_, i) => `reducer focus${i} on=ui.focus(Card) do= count := count + 1`,
  );
  return `slot count : Int = 0
${reducers.join("\n")}
tile Card = box(heading("Count: " + count.show))
${rest}`;
};

const DOES_NOT_COMPILE = warned(`slot bad : Int = "x"
tile App = column(Card)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`);

/** Compiles, with the warnings; clicking `BoomBtn` panics, and its test fails. */
const FAILS_WHEN_RUN = warned(`reducer boom on=ui.click(BoomBtn) do= panic("boom")
tile BoomBtn = button(text="go", onClick=boom)
tile App = column(Card, BoomBtn)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
test boom-counts =
    reducer-test boom
        given  = {slots: {count: 0}, event: {type: ui.click, target: BoomBtn}}
        expect = {slots: {count: 1}, effects: []}
`);

const FAILING_SCENARIO = JSON.stringify({ steps: [{ expect: { state: { count: 9 } } }] });

const warningsIn = (stderr: string): number => stderr.match(/^warning W0212 /gm)?.length ?? 0;

type LateRead = {
  verb: string;
  program: string;
  args: (file: string) => string[];
  source: string;
  /** The stream the run's verdict is written to, and the verdict. */
  verdict: ["stdout" | "stderr", string];
};

describe("the report of a failing run, read only once the CLI has exited", () => {
  it.each<LateRead>([
    {
      verb: "check",
      program: "that does not compile",
      args: (file) => ["check", file],
      source: DOES_NOT_COMPILE,
      verdict: ["stderr", "error E0201"],
    },
    {
      verb: "build",
      program: "that does not compile",
      args: (file) => ["build", file, join(tempDir(), "out")],
      source: DOES_NOT_COMPILE,
      verdict: ["stderr", "error E0201"],
    },
    {
      verb: "smoke",
      program: "that does not compile",
      args: (file) => ["smoke", file],
      source: DOES_NOT_COMPILE,
      verdict: ["stderr", "error E0201"],
    },
    {
      verb: "smoke",
      program: "that fails when it runs",
      args: (file) => ["smoke", file],
      source: FAILS_WHEN_RUN,
      verdict: ["stderr", "runtime smoke failed"],
    },
    {
      verb: "run",
      program: "that fails when it runs",
      args: (file) => ["run", file, write("fails.json", FAILING_SCENARIO)],
      source: FAILS_WHEN_RUN,
      verdict: ["stdout", "scenario FAILED"],
    },
    {
      verb: "test",
      program: "that fails when it runs",
      args: (file) => ["test", file],
      source: FAILS_WHEN_RUN,
      verdict: ["stdout", "0/1 passed"],
    },
  ])(
    "kumiki $verb, of a program $program, reaches the reader whole and exits 1",
    SPAWN,
    async ({ args, source, verdict: [stream, verdict] }) => {
      const result = await runCliReadLate(args(write("warned.kumiki", source)));
      expect(warningsIn(result.stderr)).toBe(WARNINGS);
      expect(result[stream]).toContain(verdict);
      expect(result.code).toBe(1);
    },
  );
});

// A failing run leaves exiting to Node, which would wait on a timer the run left behind.
describe("a failing run of a program whose timer is still running", () => {
  const TICKING = `slot seconds : Int = 0
reducer tick on=timer(1s) do= seconds := seconds + 1
reducer boom on=ui.click(BoomBtn) do= panic("boom")
tile BoomBtn = button(text="go", onClick=boom)
tile App = column(heading(seconds.show + "s"), BoomBtn)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
test tick-adds-two =
    reducer-test tick
        given  = {slots: {seconds: 0}, event: {type: timer}}
        expect = {slots: {seconds: 2}, effects: []}
`;

  it.each([
    { verb: "smoke", args: (file: string) => ["smoke", file] },
    {
      verb: "run",
      args: (file: string) => [
        "run",
        file,
        write("ticking.json", JSON.stringify({ steps: [{ expect: { state: { seconds: 9 } } }] })),
      ],
    },
    { verb: "test", args: (file: string) => ["test", file] },
  ])("kumiki $verb still exits 1", SPAWN, ({ args }) => {
    expect(runCli(args(write("ticking.kumiki", TICKING))).code).toBe(1);
  });
});

// The error a verb throws ends the process without waiting on what the verb left running.
describe("a verb that throws with what it started still running", () => {
  it("kumiki dev, on a port another process holds, exits 1", SPAWN, async () => {
    const holder = createServer();
    await new Promise<void>((done) => holder.listen(0, done));
    try {
      const address = holder.address();
      const port = typeof address === "object" && address !== null ? address.port : Number.NaN;
      const { stderr, code } = runCli(["dev", write("dev.kumiki", CLEAN), "--port", `${port}`]);
      expect(stderr).toContain(`Port ${port} is already in use`);
      expect(code).toBe(1);
    } finally {
      await new Promise((done) => holder.close(done));
    }
  });
});
