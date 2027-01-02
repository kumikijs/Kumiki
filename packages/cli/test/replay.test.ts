import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { regression } from "@kumikijs/examples";
import type { ReplayEvent } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatEvent, parseMockArg, replayCmd } from "../src/replay.ts";
import { runCli, SPAWN, spawns } from "./helpers/cli.ts";
import { printed } from "./helpers/console.ts";
import { warningLinesOf } from "./helpers/diagnostics.ts";
import { seed, seedLines } from "./helpers/files.ts";

const here = dirname(fileURLToPath(import.meta.url));
const COUNTER = resolve(here, "fixtures/replay/counter.kumiki");
const COUNTER_LOG = resolve(here, "fixtures/replay/counter.log.jsonl");
const PERSIST = resolve(here, "fixtures/replay/persist.kumiki");
const PERSIST_LOG = resolve(here, "fixtures/replay/persist.log.jsonl");
const STATUS_HANDLER = regression("replay-status-handler-result");
const STATUS_HANDLER_LOG = STATUS_HANDLER.replace(/\.kumiki$/, ".fixture.jsonl");
const INIT_RESULTS = regression("replay-bootstrap-init-results");
const HTTP_ERRORS_ONLY = regression("status-handler-takes-only-http-errors");

const replayCounter = (...args: string[]) =>
  runCli(["replay", COUNTER, "--from-log", COUNTER_LOG, ...args]);

describe("formatEvent panic", () => {
  it("prints category, message, location, indented stack, and cause chain", () => {
    const out = formatEvent({
      kind: "panic",
      episodeId: "ep_0001",
      stepIndex: 0,
      message: "boom",
      location: `reducer "boom"`,
      stack: "Error: boom\n    at boom (src/x.ts:1:1)\n    at outer (src/y.ts:2:2)",
      cause: [{ message: "root", stack: "Error: root\n    at inner (src/z.ts:3:3)" }],
      category: "reducer",
    });
    expect(out?.split("\n")).toEqual([
      `  [panic:reducer] boom  reducer "boom"`,
      "    at boom (src/x.ts:1:1)",
      "    at outer (src/y.ts:2:2)",
      "    Caused by: root",
      "      at inner (src/z.ts:3:3)",
    ]);
  });

  it("falls back to a single line when a log has only `message`", () => {
    const ev: ReplayEvent = { kind: "panic", episodeId: "ep_0001", stepIndex: 0, message: "boom" };
    expect(formatEvent(ev)).toBe("  [panic] boom");
  });

  it("emits the Caused-by header even when a cause link has no stack", () => {
    const out = formatEvent({
      kind: "panic",
      episodeId: "ep_0001",
      stepIndex: 0,
      message: "boom",
      cause: [{ message: "bare" }],
      category: "reducer",
    });
    expect(out).toBe("  [panic:reducer] boom\n    Caused by: bare");
  });
});

describe("formatEvent episode-end", () => {
  it("names the tile of each render panic the log recorded, and says which a boundary caught", () => {
    const ev: ReplayEvent = {
      kind: "episode-end",
      episodeId: "ep_0001",
      renderPanics: [
        { message: "get called on None", at: "Report", handled: true },
        { message: "get called on None", at: "Page", handled: false },
      ],
    };
    expect(formatEvent(ev)?.split("\n")).toEqual([
      "  (recorded render panic at Report, caught by an error-boundary, not replayed: get called on None)",
      "  (recorded render panic at Page, not replayed: get called on None)",
    ]);
  });

  it("says where replay stopped an effect chain that was still running", () => {
    const message = 'effect chain still running after 10000 reducers — stopped, "saved" not run';
    const ev: ReplayEvent = {
      kind: "episode-end",
      episodeId: "ep_0001",
      chainCut: { reducer: "saved", message },
    };
    expect(formatEvent(ev)).toBe(`  (${message})`);
  });

  it("prints nothing for an episode that ended", () => {
    expect(formatEvent({ kind: "episode-end", episodeId: "ep_0001" })).toBeNull();
  });

  it("names each `app.init` result replay handed to no reducer, after a cut chain", () => {
    const message = 'effect chain still running after 10000 reducers — stopped, "saved" not run';
    const ended = (cut: boolean): ReplayEvent => ({
      kind: "episode-end",
      episodeId: "ep_0001",
      ...(cut ? { chainCut: { reducer: "saved", message } } : {}),
      initResultsNotReplayed: ["loadUser.ok", "loadQuote.err"],
    });
    const notReplayed = "  (app.init results not replayed: loadUser.ok, loadQuote.err)";
    expect(formatEvent(ended(false))).toBe(notReplayed);
    expect(formatEvent(ended(true))).toBe(`  (${message})\n${notReplayed}`);
  });
});

describe("formatEvent of a recorded failure no longer routed to a status handler", () => {
  const unrouted = { effect: "track", reducer: "signedOut" };
  const says = "(recorded result of track is no longer routed to signedOut)";

  it("names it on the episode-start of a bootstrap entering at the handler", () => {
    const ev: ReplayEvent = {
      kind: "episode-start",
      episodeId: "ep_0001",
      trigger: { kind: "ssr.hydrate", target: "/" },
      entryResultUnrouted: unrouted,
    };
    expect(formatEvent(ev)).toBe(`episode ep_0001 — ssr.hydrate on /  ${says}`);
  });

  it("names each on the episode-end, after the app.init results not replayed", () => {
    const ev: ReplayEvent = {
      kind: "episode-end",
      episodeId: "ep_0001",
      initResultsNotReplayed: ["loadUser.ok"],
      resultsUnrouted: [unrouted, unrouted],
    };
    expect(formatEvent(ev)).toBe(
      `  (app.init results not replayed: loadUser.ok)\n  ${says}\n  ${says}`,
    );
  });
});

describe("formatEvent episode-start", () => {
  it("names the entry reducer whose recorded result is missing", () => {
    const ev: ReplayEvent = {
      kind: "episode-start",
      episodeId: "ep_0001",
      trigger: { kind: "ssr.hydrate", target: "/" },
      entryResultMissing: "load.ok",
    };
    expect(formatEvent(ev)).toBe(
      "episode ep_0001 — ssr.hydrate on /  (no recorded result for load.ok)",
    );
  });

  it("names each `app.init` emit whose recorded result is missing", () => {
    const ev: ReplayEvent = {
      kind: "episode-start",
      episodeId: "ep_0001",
      trigger: { kind: "ssr.hydrate", target: "/" },
      initResultsMissing: ["loadQuote", "loadUser"],
    };
    expect(formatEvent(ev)).toBe(
      "episode ep_0001 — ssr.hydrate on /  (no recorded result for app.init loadQuote, loadUser)",
    );
  });

  it("says nothing extra when the log carried it", () => {
    const ev: ReplayEvent = {
      kind: "episode-start",
      episodeId: "ep_0001",
      trigger: { kind: "ssr.hydrate", target: "/" },
    };
    expect(formatEvent(ev)).toBe("episode ep_0001 — ssr.hydrate on /");
  });
});

describe("formatEvent effect-end", () => {
  const end = (source: "ignored" | "missing"): ReplayEvent => ({
    kind: "effect-end",
    episodeId: "ep_0001",
    stepIndex: 3,
    name: "save",
    outcome: null,
    value: null,
    source,
  });

  it.each([
    ["an emit `ignore` or no mock dropped", end("ignored"), "  [effect-end] save (ignored)"],
    [
      "an emit a `from-log` mock had no recorded result left for",
      end("missing"),
      "  [effect-end] save (no recorded result left)",
    ],
  ])("tells apart %s", (_, ev, line) => {
    expect(formatEvent(ev)).toBe(line);
  });
});

describe("formatEvent reducer", () => {
  const ran: ReplayEvent = {
    kind: "reducer",
    episodeId: "ep_0001",
    stepIndex: 1,
    name: "save",
    slotDiffs: [{ name: "count", before: 1, after: 2 }],
  };

  it.each<[string, ReplayEvent, string]>([
    ["the slots it moved", ran, "  [reducer] save  count: 1 -> 2"],
    [
      "that a refinement refused its writes",
      { ...ran, slotDiffs: [], refused: true, env: { live: 1, unused: 0, malformed: 0 } },
      "  [reducer] save  (refused)  (env: 1 read live)",
    ],
  ])("prints %s", (_, ev, line) => {
    expect(formatEvent(ev)).toBe(line);
  });
});

describe("formatEvent bind", () => {
  const bind = (rest: Partial<Extract<ReplayEvent, { kind: "bind" }>>): ReplayEvent => ({
    kind: "bind",
    episodeId: "ep_0001",
    stepIndex: 1,
    name: "draft",
    value: "milk",
    slotDiffs: [],
    ...rest,
  });

  it.each([
    [
      "the slot it moved",
      bind({ slotDiffs: [{ name: "draft", before: "", after: "milk" }] }),
      `  [bind] draft  draft: "" -> "milk"`,
    ],
    [
      "the whole slot a path bind moved",
      bind({
        name: "form.title",
        slotDiffs: [{ name: "form", before: { title: "" }, after: { title: "milk" } }],
      }),
      `  [bind] form.title  form: {"title":""} -> {"title":"milk"}`,
    ],
    ["the value a refinement refused", bind({ refused: true }), `  [bind] draft  (refused "milk")`],
  ])("prints %s", (_, ev, line) => {
    expect(formatEvent(ev)).toBe(line);
  });
});

describe("formatEvent effect-cancel", () => {
  it("names the effect a refused emit released", () => {
    const ev: ReplayEvent = {
      kind: "effect-cancel",
      episodeId: "ep_0001",
      stepIndex: 3,
      name: "save",
    };
    expect(formatEvent(ev)).toBe("  [effect-cancel] save");
  });
});

describe("kumiki replay", () => {
  it("replays a single episode and prints its steps + final slots", SPAWN, () => {
    const { out, code } = replayCounter("ep_0001");
    expect(code).toBe(0);
    expect(out).toContain("episode ep_0001");
    expect(out).toContain("[reducer] inc");
    expect(out).toContain("count: 0 -> 1");
    expect(out).toContain("final slots:");
    expect(out).toMatch(/"count":\s*1/);
    expect(out).toContain("1 episode(s) replayed");
  });

  it("replays every episode of the log in order, carrying the slots across them", SPAWN, () => {
    const { out, code } = replayCounter();
    expect(code).toBe(0);
    const at = ["ep_0001", "ep_0002", "ep_0003"].map((id) => out.indexOf(`episode ${id}`));
    expect(at[0]).toBeGreaterThanOrEqual(0);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(out).toMatch(/"count":\s*3/);
    expect(out).toContain("3 episode(s) replayed");
  });

  it("filters to the <episode-id> it is given", SPAWN, () => {
    const { out, code } = replayCounter("ep_0002");
    expect(code).toBe(0);
    expect(out).toContain("episode ep_0002");
    expect(out).not.toContain("episode ep_0001");
    expect(out).not.toContain("episode ep_0003");
    expect(out).toContain("1 episode(s) replayed");
  });

  it("--until-step N stops replay at step N and reports stop", SPAWN, () => {
    const { out, code } = replayCounter("--until-step", "1");
    expect(code).toBe(0);
    expect(out).toContain("stopped at step 1");
    expect(out).toMatch(/"count":\s*1/);
    expect(out).not.toMatch(/"count":\s*3/);
    // The log holds three episodes; the run stopped in the first.
    expect(out).toContain("\n1 episode(s) replayed");
  });

  it.each([
    {
      mock: ["persist:ok(null)"],
      status: "saved",
      shows: [],
    },
    {
      mock: ['persist: err({"message":"blocked"})'],
      status: "blocked",
      shows: ['[effect-end] persist err = "blocked" (mock:fixed)'],
    },
    { mock: ["persist:from-log"], status: "disk full", shows: [] },
    { mock: ["persist:ignore"], status: "", shows: [] },
    {
      mock: ["persist:ignore", "navigate:from-log"],
      status: "",
      shows: ["--mock of an effect that no replayed step started: navigate\n"],
    },
  ])("--mock $mock leaves status $status", SPAWN, ({ mock, status, shows }) => {
    const { out, code } = runCli([
      "replay",
      PERSIST,
      "--from-log",
      PERSIST_LOG,
      ...mock.flatMap((m) => ["--mock", m]),
    ]);
    expect(code).toBe(0);
    for (const line of shows) expect(out).toContain(line);
    const statuses = [...out.matchAll(/"status":\s*"([^"]*)"/g)].map((m) => m[1]);
    expect(statuses.at(-1)).toBe(status);
  });

  it.each([
    [["ep_nope"], 1, /episode ep_nope not found/],
    [["--mock", "garbage"], 2, /invalid --mock/],
    [["--mock", "inc: err()"], 2, /an outcome takes exactly one JSON value/],
    [["--mock", "inc: ok(1)"], 2, /^invalid --mock 'inc': the program has no effect named "inc"$/m],
    [["--mock", "navigat: ok(1)"], 2, /no effect named "navigat" — did you mean "navigate"\?/],
    [["ep_0001", "ep_0002"], 2, /unexpected positional/],
    [["--until-step", "0"], 2, /--until-step.*positive integer/s],
  ])("%o exits %i, and replays nothing", SPAWN, (args, exit, message) => {
    const { out, stdout, code } = replayCounter(...args);
    expect(code).toBe(exit);
    expect(out).toMatch(message);
    // A replay prints its trace, its slots and its count on stdout; a refusal writes to stderr alone.
    expect(stdout).toBe("");
  });

  it("hands a reducer `app.http` names for a status the result routed to it", SPAWN, () => {
    const { stdout, code } = runCli(["replay", STATUS_HANDLER, "--from-log", STATUS_HANDLER_LOG]);
    expect(stdout).toContain('[reducer] signedOut  session: "guest" -> "signed out: HTTP 401"');
    expect(stdout).not.toContain("no recorded result");
    expect(stdout).not.toContain("entry results missing:");
    expect(code).toBe(0);
  });

  it("names an episode whose entry reducer is not in the program, and exits 1", SPAWN, () => {
    const program = seed(readFileSync(COUNTER, "utf8").replace(/\binc\b/g, "bump"));
    const episode = (id: string, step: Record<string, unknown>): string =>
      JSON.stringify({
        id,
        trigger: { kind: "ui.click", target: "IncBtn" },
        steps: [{ kind: "reducer", ...step, "slot-diffs": [], emits: [] }],
        status: "completed",
      });
    const log = seedLines(
      [
        episode("ep_inc", { name: "inc" }),
        episode("ep_bump", { name: "bump" }),
        // A hand-edited line: a `reducer` step with no `name`.
        episode("ep_anon", {}),
      ],
      "renamed.log.jsonl",
    );
    const { stdout, stderr, code } = runCli(["replay", program, "--from-log", log]);
    expect(stdout).toContain(
      'episode ep_inc — ui.click on IncBtn  (not replayed: no reducer named "inc")',
    );
    expect(stdout).toContain("[reducer] bump  count: 0 -> 1");
    expect(stdout).toContain(
      "episode ep_anon — ui.click on IncBtn  (not replayed: reducer step 1 has no name)",
    );
    expect(stdout).toContain("1 episode(s) replayed");
    expect(stderr).toContain(
      'not replayed: ep_inc: no reducer named "inc"; ep_anon: reducer step 1 has no name',
    );
    expect(code).toBe(1);
  });

  it("lists each emit a `from-log` mock found no result left for, and exits 0", spawns(3), () => {
    // Each click emitted `persist`, and the log recorded no result for either.
    const click = (id: string, count: number): string =>
      JSON.stringify({
        id,
        trigger: { kind: "ui.click", target: "IncBtn" },
        steps: [
          {
            kind: "reducer",
            name: "inc",
            "slot-diffs": [{ name: "count", before: count - 1, after: count }],
            emits: ["persist"],
          },
        ],
        status: "completed",
      });
    const log = seedLines([click("ep_0001", 1), click("ep_0002", 2)], "unanswered.log.jsonl");
    const replay = (mock: string, ...args: string[]) =>
      runCli(["replay", PERSIST, "--from-log", log, "--mock", `persist: ${mock}`, ...args]);

    const fromLog = replay("from-log");
    expect(fromLog.stdout).toContain("[effect-end] persist (no recorded result left)");
    expect(fromLog.stdout).toContain(
      "from-log results missing: ep_0001: persist, ep_0002: persist\n",
    );
    expect(fromLog.code).toBe(0);

    // Step 3 is the first episode's `effect-end`: the run stops on it, and lists it alone.
    const stopped = replay("from-log", "--until-step", "3");
    expect(stopped.stdout).toContain("[effect-end] persist (no recorded result left)");
    expect(stopped.stdout).toContain(
      "from-log results missing: ep_0001: persist\n(stopped at step 3)",
    );
    expect(stopped.code).toBe(0);

    const ignored = replay("ignore");
    expect(ignored.stdout).toContain("[effect-end] persist (ignored)");
    expect(ignored.stdout).not.toContain("results missing");
    expect(ignored.code).toBe(0);
  });

  it("missing --from-log shows usage and exits 2", SPAWN, () => {
    const { out, code } = runCli(["replay", COUNTER]);
    expect(code).toBe(2);
    expect(out).toMatch(/--from-log/);
  });
});

describe("kumiki replay of a bootstrap whose `app.init` results it cannot all hand over", () => {
  afterEach(() => {
    process.exitCode = undefined;
  });

  it("names each in the trace and a summary line, and leaves the exit code alone", async () => {
    const bootstrap = (id: string, steps: Record<string, unknown>[]): string =>
      JSON.stringify({
        id,
        trigger: { kind: "ssr.hydrate", target: "/" },
        steps,
        status: "completed",
      });
    const start = (name: string, args: string) => ({ kind: "effect-start", name, args });
    const end = (name: string, value: string) => ({
      kind: "effect-end",
      name,
      result: "ok",
      value,
    });
    const red = (name: string) => ({ kind: "reducer", name, "slot-diffs": [], emits: [] });
    const log = seedLines(
      [
        // `loadUser`'s result is gone.
        bootstrap("ep_lost", [
          start("loadQuote", "today"),
          start("loadUser", "me"),
          end("loadQuote", "Stay curious"),
          red("showQuote"),
        ]),
        // The entry's result has no `effect-start`, so replay runs `markQuoted` alone.
        bootstrap("ep_trimmed", [
          start("loadUser", "me"),
          end("loadUser", "Yui"),
          end("loadQuote", "Stay curious"),
          red("markQuoted"),
        ]),
      ],
      "init-results.log.jsonl",
    );
    const { out, err } = await printed(() =>
      replayCmd(INIT_RESULTS, [], { fromLog: log, mocks: {} }),
    );
    expect(out).toContain(
      "episode ep_lost — ssr.hydrate on /  (no recorded result for app.init loadUser)\n",
    );
    expect(out).toContain("  (app.init results not replayed: loadUser.ok)\n");
    expect(out).toContain(
      "app.init results missing: ep_lost: loadUser\napp.init results not replayed: ep_trimmed: loadUser.ok\n",
    );
    expect(err).toBe("");
    expect(process.exitCode).toBeUndefined();
  });
});

describe("kumiki replay of the bootstrap a page was served", () => {
  it("says it took the bootstrap's writes as recorded, and shows them", async () => {
    const log = seedLines(
      [
        JSON.stringify({
          id: "ep_page",
          trigger: { kind: "ssr.hydrate", target: "/" },
          steps: [
            { kind: "effect-start", name: "loadUser" },
            { kind: "effect-end", name: "loadUser", result: "ok" },
            {
              kind: "reducer",
              name: "showUser",
              "slot-diffs": [{ name: "user", before: "guest", after: "Yui" }],
              emits: [],
            },
          ],
          status: "completed",
          withheld: true,
        }),
      ],
      "page-bootstrap.log.jsonl",
    );
    const { out, err } = await printed(() =>
      replayCmd(INIT_RESULTS, [], { fromLog: log, mocks: {} }),
    );
    expect(out).toContain(
      "episode ep_page — ssr.hydrate on /  (taken as recorded: a page's bootstrap holds no effect's value)\n",
    );
    expect(out).toContain('  [reducer] showUser  user: "guest" -> "Yui"\n');
    expect(out).toContain("taken as recorded: ep_page\n\n0 episode(s) replayed");
    expect(err).toBe("");
    expect(process.exitCode).toBeUndefined();
  });
});

describe("a --mock outcome carries exactly one JSON value", () => {
  it.each(["ok()", "err()", "ok( )", "err(\t)"])("refuses %j, which names no value", (spec) => {
    const outcome = spec.slice(0, spec.indexOf("("));
    expect(() => parseMockArg(`save: ${spec}`)).toThrow(
      `invalid --mock 'save: ${spec}': an outcome takes exactly one JSON value; write ${outcome}(null) for null`,
    );
  });

  it.each([
    ["ok(null)", { policy: "fixed", outcome: "ok", value: null }],
    ["err(null)", { policy: "fixed", outcome: "err", value: null }],
    ['err("quota")', { policy: "fixed", outcome: "err", value: "quota" }],
    ['ok({"id": "u1"})', { policy: "fixed", outcome: "ok", value: { id: "u1" } }],
    ["from-log", { policy: "from-log" }],
    ["ignore", { policy: "ignore" }],
  ])("reads %j", (spec, policy) => {
    expect(parseMockArg(`save: ${spec}`)).toEqual({ effect: "save", policy });
  });
});

describe("kumiki replay and the warnings of the compile it runs", () => {
  /** The counter with a reducer on a `ui.focus` its tile can never fire: W0212. */
  const WARNED = `${readFileSync(COUNTER, "utf8")}
reducer peek on=ui.focus(Card) do= count := count
tile Card = box(heading("Count"))
`;
  // As `kumiki check` prints it, computed in-process: the line names no file.
  const warning = warningLinesOf(WARNED);

  it("the warned program warns once, as the other cases assume", () => {
    expect(warning).toMatch(/^[^\n]*\bW0212 ui-event-tile-mismatch at \d+:\d+: [^\n]+\n$/);
  });

  it("prints them on stderr and its output as for a clean program", spawns(2), () => {
    const clean = replayCounter("ep_0001");
    const warned = runCli(["replay", seed(WARNED), "--from-log", COUNTER_LOG, "ep_0001"]);
    expect(warned).toMatchObject({ stdout: clean.stdout, stderr: warning, code: 0 });
    expect(clean).toMatchObject({ stderr: "", code: 0 });
  });

  it.each([
    {
      failure: "an entry it cannot replay",
      program: WARNED.replace(/\binc\b/g, "bump"),
      log: () => COUNTER_LOG,
      id: "ep_0001",
      says: "not replayed: ",
    },
    {
      failure: "a log that does not parse",
      program: WARNED,
      log: () => seed("{", "bad.log.jsonl"),
      id: "ep_0001",
      says: "invalid episode log '",
    },
    {
      failure: "an episode the log does not hold",
      program: WARNED,
      log: () => COUNTER_LOG,
      id: "ep_9999",
      says: `episode ep_9999 not found in ${COUNTER_LOG}`,
    },
  ])(
    "prints them ahead of what a replay that fails on $failure prints on stderr",
    SPAWN,
    ({ program, log, id, says }) => {
      const { stderr, code } = runCli(["replay", seed(program), "--from-log", log(), id]);
      expect(code).toBe(1);
      expect(stderr.slice(0, warning.length + says.length)).toBe(warning + says);
    },
  );
});

describe("kumiki replay of an effect chain that does not end", () => {
  // Every `save.ok` emits `save` again, so under `ok(1)` the chain never ends.
  const ENDLESS = `slot saves : Int = 0
effect save cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "k", value: $1}
reducer start on=ui.click(Btn) do= emit save(0)
reducer saved on=save.ok(_, _) do=
    saves := saves + 1
    emit save(0)
tile Btn = button(text="go", onClick=start)
tile App = column(heading("saves = " + saves.show), Btn)
app EndlessChain caps=[storage.write] routes={"/" -> App, "/404" -> App} init=[]
`;
  const CUT = 'effect chain still running after 10000 reducers — stopped, "saved" not run';
  const clickLog = () =>
    seedLines(
      [
        JSON.stringify({
          id: "ep_0001",
          trigger: { kind: "ui.click", target: "Btn", payload: {} },
          steps: [{ kind: "reducer", name: "start", "slot-diffs": [], emits: [] }],
          status: "completed",
        }),
      ],
      "endless.log.jsonl",
    );
  // Its trace of 30000 lines is longer than the 1 MiB `runCli` reads by default.
  const TRACE = { maxBuffer: 8 * 2 ** 20 };

  afterEach(() => {
    process.exitCode = undefined;
  });

  it.each([
    {
      stop: "runs to the end",
      until: [],
      tail: `  [signal-update] dirty=[saves]\n  (${CUT})\nfinal slots: {"saves":9999}\n`,
    },
    {
      stop: "stops on the signal-update after the cut",
      until: ["--until-step", "30001"],
      tail: `  [signal-update] dirty=[saves]\nfinal slots: {"saves":9999}\n(stopped at step 30001)\n`,
    },
  ])(
    "stops it after 10000 reducers, says so after the whole trace, and exits 1, when replay $stop",
    SPAWN,
    ({ until, tail }) => {
      const args = ["replay", seed(ENDLESS), "--from-log", clickLog(), "--mock", "save: ok(1)"];
      const { stdout, stderr, code } = runCli([...args, ...until], TRACE);
      const replayed = "\n1 episode(s) replayed\n";
      expect(stdout.slice(-(tail.length + replayed.length))).toBe(tail + replayed);
      expect(stderr).toBe(`chains cut: ep_0001: ${CUT}\n`);
      expect(code).toBe(1);
    },
  );

  it("sets the exit code to 1 rather than calling process.exit", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("process.exit called");
    });
    try {
      const mocks = { save: parseMockArg("save: ok(1)").policy };
      const { err } = await printed(() =>
        replayCmd(seed(ENDLESS), [], { fromLog: clickLog(), mocks }),
      );
      expect(exit).not.toHaveBeenCalled();
      expect(err).toBe(`chains cut: ep_0001: ${CUT}`);
      expect(process.exitCode).toBe(1);
    } finally {
      exit.mockRestore();
    }
  });
});

describe("kumiki replay of a log whose status handler ran on a failure the program no longer routes there", () => {
  afterEach(() => {
    process.exitCode = undefined;
  });

  it("names it in the trace and a summary line, and leaves the exit code alone", async () => {
    const log = seedLines(
      [
        JSON.stringify({
          id: "ep_fire",
          trigger: { kind: "ui.click", target: "TrackBtn", payload: { $el: {}, $event: {} } },
          steps: [
            { kind: "reducer", name: "fire", "slot-diffs": [], emits: ["track"] },
            { kind: "effect-start", name: "track", args: { name: "click" } },
            {
              kind: "effect-end",
              name: "track",
              result: "err",
              value: { status: 401, message: "locked" },
            },
            { kind: "reducer", name: "refused", "slot-diffs": [], emits: [] },
            { kind: "reducer", name: "signedOut", "slot-diffs": [], emits: [] },
          ],
          status: "completed",
        }),
      ],
      "unrouted.log.jsonl",
    );
    const { out, err } = await printed(() =>
      replayCmd(HTTP_ERRORS_ONLY, ["telemetry.track"], {
        fromLog: log,
        mocks: { track: { policy: "from-log" } },
      }),
    );
    expect(out).toContain("  (recorded result of track is no longer routed to signedOut)\n");
    expect(out).toContain("results no longer routed: ep_fire: track to signedOut\n");
    expect(out).toContain('final slots: {"session":"guest","problem":"locked"}');
    expect(err).toBe("");
    expect(process.exitCode).toBeUndefined();
  });
});
