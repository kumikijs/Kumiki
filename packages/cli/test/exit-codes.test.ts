import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN, spawns } from "./helpers/cli.ts";
import { seed, tempDir } from "./helpers/files.ts";
import {
  CLEAN,
  FIXABLE,
  lockedByA,
  UNPARSABLE,
  UNPARSABLE_MESSAGE,
  UNPARSABLE_REPORT,
  WARN_ONLY,
  write,
} from "./helpers/sources.ts";

describe("kumiki check", () => {
  it("names the severity of each diagnostic it prints, and exits 1 for the error", SPAWN, () => {
    const src = WARN_ONLY.replace("column(Card)", "column(Card, text(totl.show))");
    const { stdout, stderr, code } = runCli(["check", write("severity.kumiki", src)]);
    expect(stderr.trimEnd().split("\n")).toEqual([
      expect.stringMatching(/^warning W0212 ui-event-tile-mismatch at 2:17: /),
      'error E0103 undef-ref at 4:30: Reference to undefined name "totl"',
      "What a code means, and how to fix it: kumiki explain E0103",
    ]);
    expect(stdout).toBe("");
    expect(code).toBe(1);
  });

  it("prints what does not parse as a diagnostic, and exits 1", SPAWN, () => {
    const { stdout, stderr, code } = runCli(["check", write("broken.kumiki", UNPARSABLE)]);
    expect(stderr).toBe(UNPARSABLE_REPORT);
    expect(stdout).toBe("");
    expect(code).toBe(1);
  });

  it("unions the scope flags instead of keeping the first", SPAWN, () => {
    const src = `slot count : Int = "zero"
tile App = column(heading("Count: " + cnt.show))
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
    const { stderr, code } = runCli(["check", write("scope.kumiki", src), "--types", "--refs"]);
    expect(stderr).toContain("E0103");
    expect(stderr).toContain("E0201");
    expect(code).toBe(1);
  });

  it("still narrows when only one scope is given", SPAWN, () => {
    const src = `slot count : Int = 0
tile App = column(heading(count))
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
    const { stdout, code } = runCli(["check", write("scope-one.kumiki", src), "--refs"]);
    expect(stdout).toContain("ok");
    expect(code).toBe(0);
  });
});

describe("kumiki refs / view", () => {
  it("fails on a qname that is not defined", SPAWN, () => {
    const { stderr, code } = runCli(["refs", write("refs.kumiki", CLEAN), "slot.nope"]);
    expect(stderr).toContain('Definition "slot.nope" not found');
    expect(code).toBe(1);
  });

  it(
    "fails on a qname that is not defined under view --with-deps, as without it",
    spawns(2),
    () => {
      const file = write("view-deps.kumiki", CLEAN);
      const res = runCli(["view", file, "slot.nope", "--with-deps"]);
      expect(res).toMatchObject({
        stdout: "",
        stderr: 'Definition "slot.nope" not found\n',
        code: 1,
      });
      expect(runCli(["view", file, "slot.nope"])).toEqual(res);
    },
  );

  it("prints a defined qname after its dependencies under view --with-deps", SPAWN, () => {
    const res = runCli(["view", write("view-deps-ok.kumiki", CLEAN), "tile.App", "--with-deps"]);
    expect(res).toMatchObject({
      stdout: 'slot count : Int = 0\n\ntile App = column(heading("Count: " + count.show))\n',
      stderr: "",
      code: 0,
    });
  });

  it("succeeds for a defined qname with no referrers", SPAWN, () => {
    const { stdout, code } = runCli(["refs", write("refs-ok.kumiki", CLEAN), "app.Demo"]);
    expect(stdout).toContain("(no references to app.Demo)");
    expect(code).toBe(0);
  });

  it("succeeds when the file exists but has no history", SPAWN, () => {
    const { stdout, code } = runCli([
      "view",
      write("history.kumiki", CLEAN),
      "slot.count",
      "--history",
    ]);
    expect(stdout).toContain("(no history for slot.count)");
    expect(code).toBe(0);
  });
});

describe("kumiki list", () => {
  it("rejects a word that labels no definition", SPAWN, () => {
    const { stderr, code } = runCli(["list", write("list.kumiki", CLEAN), "bogus"]);
    expect(stderr).toContain("bogus");
    expect(stderr).toContain("slot");
    expect(code).toBe(2);
  });

  it("succeeds for a real label with no definitions under it", SPAWN, () => {
    const { stdout, code } = runCli(["list", write("list-empty.kumiki", CLEAN), "motion"]);
    expect(stdout.trim()).toBe("");
    expect(code).toBe(0);
  });

  it.each([
    { filter: "no filter", rest: [] },
    { filter: "a filter", rest: ["slot"] },
  ])("marks a definition that does not parse, with $filter", SPAWN, ({ rest }) => {
    const { stdout, stderr, code } = runCli([
      "list",
      write("list-broken.kumiki", UNPARSABLE),
      ...rest,
    ]);
    expect(stdout).toBe(
      `slot     count  (1-2)  does not parse (E0000 at 2:1): ${UNPARSABLE_MESSAGE}\n`,
    );
    expect(stderr).toBe("");
    expect(code).toBe(0);
  });
});

describe("a file with a definition that does not parse", () => {
  const count = "slot.count";
  const setCount = JSON.stringify({
    op: "replace",
    layer: "slot",
    name: "count",
    body: "Int = 2",
    prev: "slot count : Int = 1",
    "op-id": "op_1",
  });

  it.each([
    { verb: "view", rest: [count], printed: UNPARSABLE },
    { verb: "view", rest: [count, "--with-deps"], printed: UNPARSABLE },
    { verb: "view", rest: [count, "--hash"], printed: expect.stringMatching(/^[0-9a-f]{16}\n$/) },
  ])("has it printed by $verb $rest, and why it does not parse beside it", SPAWN, (run) => {
    const { stdout, stderr, code } = runCli([run.verb, seed(UNPARSABLE), ...run.rest]);
    expect(stdout).toEqual(run.printed);
    expect(stderr).toBe(`error E0000 parse-error at 2:1: ${UNPARSABLE_MESSAGE}\n`);
    expect(code).toBe(0);
  });

  it.each([
    { verb: "add", rest: ["slot", "x", ": Int = 1"] },
    { verb: "add", rest: ["slot", "count", "Int = 1"] },
    { verb: "replace", rest: [count, "Int = (2"] },
    { verb: "rename", rest: [count, "total"] },
  ])("exits 1 from $verb $rest, and writes nothing", SPAWN, ({ verb, rest }) => {
    const file = seed(UNPARSABLE);
    const { stdout, stderr, code } = runCli([verb, file, ...rest]);
    expect(stderr).toMatch(/E0000 at \d:\d/);
    expect(stdout).toBe("");
    expect(code).toBe(1);
    expect(readFileSync(file, "utf8")).toBe(UNPARSABLE);
    expect(readdirSync(dirname(file))).toEqual(["app.kumiki"]);
  });

  it("has it written again by replace", SPAWN, () => {
    const file = seed(UNPARSABLE);
    const { stdout, stderr, code } = runCli(["replace", file, count, "Int = 2"]);
    expect(stdout).toMatch(/^replaced slot\.count {2}\(op_\w+\)\n$/);
    expect(stderr).toBe("");
    expect(code).toBe(0);
    expect(readFileSync(file, "utf8")).toBe("slot count : Int = 2\n");
  });

  it("has it written again by patch apply and patch revert", spawns(2), () => {
    const ops = seed(`${setCount}\n`, "ops.jsonl");
    const file = seed(UNPARSABLE);
    expect(runCli(["patch", "apply", file, ops])).toMatchObject({ stderr: "", code: 0 });
    expect(readFileSync(file, "utf8")).toBe("slot count : Int = 2\n");

    writeFileSync(file, UNPARSABLE);
    writeFileSync(`${file}.kumiki-ops.jsonl`, `${setCount}\n`);
    expect(runCli(["patch", "revert", file, "op_1"])).toMatchObject({ stderr: "", code: 0 });
    expect(readFileSync(file, "utf8")).toBe("slot count : Int = 1\n");
  });

  it("is left as it is by an add that would close what it leaves open", SPAWN, () => {
    const open = 'slot s : Text = "a';
    const file = seed(open);
    const { stderr, code } = runCli(["add", file, "slot", "x", 'Int = 1 # "']);
    expect(stderr).toContain("add rejected: writing slot.x would change slot.s too");
    expect(code).toBe(1);
    expect(readFileSync(file, "utf8")).toBe(open);
    expect(readdirSync(dirname(file))).toEqual(["app.kumiki"]);
  });

  it("exits 0 from view --history, which reads only the op log", SPAWN, () => {
    const file = write("unparsable-history.kumiki", UNPARSABLE);
    expect(runCli(["view", file, count, "--history"])).toMatchObject({
      stdout: "(no history for slot.count)\n",
      stderr: "",
      code: 0,
    });
  });
});

describe("argument shape", () => {
  it("prints a commander parse failure exactly once", SPAWN, () => {
    const { stderr, code } = runCli(["check", write("dup.kumiki", CLEAN), "--bogus"]);
    const hits = stderr.split("unknown option '--bogus'").length - 1;
    expect(hits).toBe(1);
    expect(stderr).toContain("Usage: kumiki check");
    expect(code).toBe(2);
  });

  it("exits 2 for a missing positional, before reading anything", SPAWN, () => {
    const { stderr, code } = runCli(["build", write("noout.kumiki", CLEAN)]);
    expect(stderr).toContain("Usage: kumiki build");
    expect(code).toBe(2);
  });
});

describe("kumiki lock / unlock", () => {
  it("lock exits 1 for a pattern another agent's overlaps, and 0 for its holder", spawns(2), () => {
    const file = write("lock.kumiki", CLEAN);
    const locks = lockedByA(file);
    const granted = readFileSync(locks, "utf8");

    const { stderr, code } = runCli(["lock", file, "agent:b", "slot.count"]);
    expect(stderr).toContain('"slot.*", held by agent:a');
    expect(code).toBe(1);
    expect(readFileSync(locks, "utf8")).toBe(granted);

    expect(runCli(["lock", file, "agent:a", "slot.*"]).code).toBe(0);
  });

  it("lock exits 2 for a pattern that names no glob, before reading anything", SPAWN, () => {
    const file = write("lock-no-glob.kumiki", CLEAN);
    const { stderr, code } = runCli(["lock", file, "agent:a", " , "]);
    expect(stderr).toContain('lock pattern " , " names no glob');
    expect(stderr).toContain("Usage: kumiki lock");
    expect(code).toBe(2);
    expect(existsSync(`${file}.kumiki-locks.json`)).toBe(false);
  });

  it("unlock exits 1 for an agent that holds no lock, and 0 for one that does", spawns(2), () => {
    const file = write("unlock.kumiki", CLEAN);
    const none = runCli(["unlock", file, "agent:x"]);
    expect(none.stderr).toContain("agent:x holds no lock");
    expect(none.code).toBe(1);
    expect(existsSync(`${file}.kumiki-locks.json`)).toBe(false);

    lockedByA(file);
    expect(runCli(["unlock", file, "agent:a"]).code).toBe(0);
  });

  it(
    "lock and unlock exit 1 for a file that does not exist, and write no lock file",
    spawns(4),
    () => {
      const file = join(tempDir(), "lock-missing.kumiki");
      const locks = `${file}.kumiki-locks.json`;
      const refused = { stdout: "", stderr: `File "${file}" not found\n`, code: 1 };
      expect(runCli(["lock", file, "agent:a", "slot.*"])).toMatchObject(refused);
      expect(existsSync(locks)).toBe(false);
      expect(runCli(["unlock", file, "agent:a"])).toMatchObject(refused);
      expect(existsSync(locks)).toBe(false);

      writeFileSync(file, CLEAN);
      const granted = runCli(["lock", file, "agent:a", "slot.*"]);
      expect(granted).toMatchObject({ stdout: "locked slot.* for agent:a\n", stderr: "", code: 0 });
      const held = { entries: [{ agent: "agent:a", patterns: ["slot.*"] }] };
      expect(JSON.parse(readFileSync(locks, "utf8"))).toEqual(held);
      const released = runCli(["unlock", file, "agent:a"]);
      expect(released).toMatchObject({ stdout: "unlocked agent:a\n", stderr: "", code: 0 });
      expect(JSON.parse(readFileSync(locks, "utf8"))).toEqual({ entries: [] });
    },
  );
});

// Each case runs in a directory of its own, so a file the verb leaves beside the source, or a
// change to one it was given, shows up.
describe("a lock file not in the shape lock writes", () => {
  const SOURCE = `${CLEAN}slot spare : Int = 0\n`;
  // `patterns` is one string, not a list of one: read a character at a time,
  // its `*` would lock every definition.
  const LOCKS = '{"entries":[{"agent":"agent:a","patterns":"slot.*"}]}\n';
  const OPS = "ops.jsonl";
  const ADDED = "op_0000000000AAAAAAAAAAAAAAAA";
  /** An op log in which `ADDED` added `slot.spare`, so it can be reverted. */
  const LOG = `${JSON.stringify({
    op: "add",
    layer: "slot",
    name: "spare",
    body: "Int = 0",
    author: "agent:a",
    ts: 0,
    "op-id": ADDED,
    "parent-ops": [],
    "depends-on": [],
  })}\n`;

  /**
   * A command line for each verb that reads the lock file, given the source file and its directory,
   * with what its message puts before the refusal.
   */
  const CASES: Array<readonly [argv: (file: string, at: string) => string[], prefix: string]> = [
    [(f) => ["add", f, "slot", "x", "Int", "=", "1"], ""],
    [(f) => ["replace", f, "tile.App", "column(heading(count.show))"], ""],
    [(f) => ["remove", f, "slot.spare"], ""],
    [(f) => ["rename", f, "slot.spare", "extra"], ""],
    [(f) => ["edit", f, "slot.spare", JSON.stringify({ find: "0", replace: "1" })], ""],
    [(f, at) => ["patch", "apply", f, join(at, OPS)], "patch apply rejected: "],
    [(f) => ["patch", "revert", f, ADDED], ""],
    [(f) => ["lock", f, "agent:b", "tile.*"], ""],
    [(f) => ["unlock", f, "agent:a"], ""],
  ];

  const refusal = (locks: string): string =>
    `Lock file "${locks}" is unreadable: entries[0].patterns is not a list. Fix it to the shape \`lock\` writes, {"entries": [{"agent": "agent:a", "patterns": ["slot.*"]}]}, or delete it to release every lock.`;

  it.each(
    CASES.map(([argv, prefix]) => [argv("app.kumiki", ".").join(" "), argv, prefix] as const),
  )(
    "kumiki %s exits 1 naming the lock file and what is wrong with it, and changes no file",
    SPAWN,
    (_label, argv, prefix) => {
      const at = tempDir();
      const file = join(at, "app.kumiki");
      const locks = `${file}.kumiki-locks.json`;
      const files: Record<string, string> = {
        "app.kumiki": SOURCE,
        "app.kumiki.kumiki-locks.json": LOCKS,
        "app.kumiki.kumiki-ops.jsonl": LOG,
        [OPS]: `${JSON.stringify({ op: "add", layer: "slot", name: "x", body: "Int = 1" })}\n`,
      };
      for (const [name, content] of Object.entries(files)) writeFileSync(join(at, name), content);

      expect(runCli(argv(file, at))).toMatchObject({
        stdout: "",
        stderr: `Error: ${prefix}${refusal(locks)}\n`,
        code: 1,
      });
      expect(readdirSync(at).sort()).toEqual(Object.keys(files).sort());
      for (const [name, content] of Object.entries(files)) {
        expect(readFileSync(join(at, name), "utf8"), name).toBe(content);
      }
    },
  );

  // A clean file has no repair to write, so `fix` reads the lock file only for one it can repair.
  it(
    "kumiki fix --apply exits 1 naming the lock file and what is wrong with it, and changes no file",
    SPAWN,
    () => {
      const at = tempDir();
      const file = join(at, "app.kumiki");
      const locks = `${file}.kumiki-locks.json`;
      writeFileSync(file, FIXABLE);
      writeFileSync(locks, LOCKS);

      expect(runCli(["fix", file, "--apply"])).toMatchObject({
        stdout: "",
        stderr: `Error: ${refusal(locks)}\n`,
        code: 1,
      });
      expect(readdirSync(at).sort()).toEqual(["app.kumiki", "app.kumiki.kumiki-locks.json"]);
      expect(readFileSync(file, "utf8")).toBe(FIXABLE);
      expect(readFileSync(locks, "utf8")).toBe(LOCKS);
    },
  );
});
