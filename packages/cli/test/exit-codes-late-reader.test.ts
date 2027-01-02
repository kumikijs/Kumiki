import { createServer } from "node:net";
import { join } from "node:path";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import {
  CHILD_TIMEOUT_MS,
  runCli,
  runCliReadLate,
  runCliStdoutClosed,
  runNodeReadLate,
  SPAWN,
} from "./helpers/cli.ts";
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

// On Windows a pipe write blocks, so the two children below read the same there.
describe.skipIf(process.platform === "win32")("the late reader itself", () => {
  const BYTES = 600_000;
  const writing = (end: string): string[] => [
    "-e",
    `process.stdout.write("x".repeat(${BYTES})); ${end}`,
  ];

  it(
    "reads all of a child that sets its exit code and returns, having made it wait",
    SPAWN,
    async () => {
      const result = await runNodeReadLate(
        writing("process.exitCode = 1;"),
        "a child that returns",
      );
      expect(result.waited).toBe(true);
      expect(result.stdout).toHaveLength(BYTES);
      expect(result.code).toBe(1);
    },
  );

  it("reads only the start of a child that calls process.exit(1) at once", SPAWN, async () => {
    const result = await runNodeReadLate(writing("process.exit(1);"), "a child that exits");
    expect(result.waited).toBe(false);
    expect(result.stdout.length).toBeLessThan(BYTES);
    expect(result.code).toBe(1);
  });
});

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
      // Otherwise the report fit in what the system takes before anyone reads, and losing its end
      // could not show.
      expect(result.waited).toBe(true);
      expect(warningsIn(result.stderr)).toBe(WARNINGS);
      expect(result[stream]).toContain(verdict);
      expect(result.code).toBe(1);
    },
  );
});

// A run leaves exiting to Node, which would wait on a timer the run left behind.
describe("a run of a program that starts a timer", () => {
  const TICKING = `slot count : Int = 0
reducer tick on=timer(1s) do= count := count + 1
reducer boom on=ui.click(BoomBtn) do= panic("boom")
tile BoomBtn = button(text="go", onClick=boom)
tile App = column(heading(count.show + "s"), BoomBtn)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
  // Up for longer than a child is given, so a toast the run left up would stop the child.
  const TOASTED = `slot count : Int = 0
reducer boom on=ui.click(BoomBtn) do= panic("boom")
reducer told on=app.error do= emit toast({kind: "error", text: "Something went wrong", duration: Some(Duration.ms(${10 * CHILD_TIMEOUT_MS}))})
tile BoomBtn = button(text="go", onClick=boom)
tile App = column(heading("Count: " + count.show), BoomBtn)
app Demo
    caps   = [notification.show]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
  const programs = [
    { timer: "a timer reducer", source: TICKING },
    { timer: "a toast it shows on a panic", source: TOASTED },
  ];
  const verbs = [
    { verb: "smoke", args: (file: string) => ["smoke", file] },
    {
      verb: "run",
      args: (file: string) => [
        "run",
        file,
        write(
          "failing.json",
          JSON.stringify({
            steps: [{ do: { clickText: "go" } }, { expect: { state: { count: 9 } } }],
          }),
        ),
      ],
    },
  ];

  it.each(programs.flatMap((program) => verbs.map((verb) => ({ ...program, ...verb }))))(
    "kumiki $verb, failing, with $timer, still exits 1",
    SPAWN,
    ({ args, source }) => {
      expect(runCli(args(write("timed.kumiki", source))).code).toBe(1);
    },
  );

  it("kumiki run, passing, with a toast up for ten minutes, exits 0", SPAWN, () => {
    const file = regression("a-toast-goes-with-its-app");
    expect(runCli(["run", file, file.replace(/\.kumiki$/, ".scenario.json")]).code).toBe(0);
  });
});

// The error a verb throws ends the process without waiting on what the verb left running.
describe("a verb that throws with what it started still running", () => {
  it("kumiki dev, on a port another process holds, exits 1", SPAWN, async () => {
    const holder = createServer();
    await new Promise<void>((done) => holder.listen(0, "localhost", done));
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

// The write that waits for the output fails once its reader has gone; the run's failure is still
// the one reported. Not run on Windows, where this was not checked.
describe.skipIf(process.platform === "win32")(
  "a verb that throws, its stdout read by nobody",
  () => {
    it(
      "kumiki smoke, of a program that does not compile, exits 1 with no unhandled error",
      SPAWN,
      async () => {
        const broken = write(
          "broken.kumiki",
          CLEAN.replace("slot count : Int = 0", 'slot count : Int = "x"'),
        );
        const { stderr, code } = await runCliStdoutClosed(["smoke", broken]);
        expect(stderr).toContain("error E0201");
        expect(stderr).not.toContain("Unhandled 'error'");
        expect(code).toBe(1);
      },
    );
  },
);
