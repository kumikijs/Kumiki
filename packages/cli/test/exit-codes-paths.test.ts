import { readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { NO_PROGRAM, tempDir } from "./helpers/files.ts";

// Each case runs in a directory of its own holding only the auxiliary files some verb is given, so
// a sidecar (a lock file, a write lock, an op log, a build directory, Vite's cache) left beside the
// path shows up as a name that was not there before.
describe.each(NO_PROGRAM)("a path that %s", (_what, { name, make, refusal, free }) => {
  const SCENARIO = "scenario.json";
  const OPS = "ops.jsonl";
  const LOG = "episodes.jsonl";
  const AUX: Record<string, string> = {
    [SCENARIO]: JSON.stringify({ steps: [] }),
    [OPS]: `${JSON.stringify({ op: "add", layer: "slot", name: "x", body: "Int = 1" })}\n`,
    [LOG]: "",
  };

  /** A command line for each verb, given the path and the directory it is in. */
  const CASES: Array<(file: string, at: string) => string[]> = [
    (f) => ["add", f, "slot", "x", "Int", "=", "1"],
    (f) => ["replace", f, "slot.count", "Int", "=", "1"],
    (f) => ["remove", f, "slot.count"],
    (f) => ["rename", f, "slot.count", "total"],
    (f) => ["edit", f, "slot.count", JSON.stringify({ find: "0", replace: "1" })],
    (f, at) => ["patch", "apply", f, join(at, OPS)],
    (f) => ["patch", "revert", f, "op_0000000000AAAAAAAAAAAAAAAA"],
    (f) => ["lock", f, "agent:a", "slot.*"],
    (f) => ["unlock", f, "agent:a"],
    (f) => ["fix", f],
    (f) => ["fix", f, "--apply"],
    (f) => ["fix", f, "--auto-patch", "inc-works"],
    (f) => ["check", f],
    (f) => ["list", f],
    (f) => ["view", f, "slot.count"],
    (f) => ["view", f, "slot.count", "--hash"],
    (f) => ["view", f, "slot.count", "--with-deps"],
    (f) => ["view", f, "slot.count", "--history"],
    (f) => ["refs", f, "slot.count"],
    (f, at) => ["build", f, join(at, "out")],
    (f) => ["smoke", f],
    (f) => ["test", f],
    (f, at) => ["run", f, join(at, SCENARIO)],
    (f, at) => ["replay", f, "--from-log", join(at, LOG)],
    (f) => ["dev", f, "--port", "0"],
  ];

  const begins = (argv: string[]): boolean => argv[0] === "add" || argv[1] === "apply";
  const refused = CASES.filter((argv) => !(free && begins(argv(name, "."))));

  it.each(refused.map((argv) => [argv(name, ".").join(" "), argv] as const))(
    "kumiki %s exits 1 naming the path, and leaves nothing beside it",
    SPAWN,
    (_label, argv) => {
      const at = tempDir();
      for (const [aux, content] of Object.entries(AUX)) writeFileSync(join(at, aux), content);
      const file = join(at, name);
      make(file);
      const before = readdirSync(at).sort();
      const refused = { stdout: "", stderr: `${refusal(file)}\n`, code: 1 };
      expect(runCli(argv(file, at))).toMatchObject(refused);
      expect(readdirSync(at).sort()).toEqual(before);
    },
  );
});

describe("a relative .kumiki path", () => {
  it("is named resolved against the working directory", SPAWN, () => {
    const at = realpathSync(tempDir());
    const refused = { stdout: "", stderr: `File "${join(at, "missing.kumiki")}" not found\n` };
    expect(runCli(["check", "missing.kumiki"], { cwd: at })).toMatchObject({ ...refused, code: 1 });
  });
});

describe("an argument of the wrong shape beside a .kumiki file that does not exist", () => {
  const CASES: Array<(file: string, at: string) => string[]> = [
    (f) => ["lock", f, "agent:a", ","],
    (f, at) => ["replay", f, "--from-log", join(at, "episodes.jsonl"), "--mock", "bogus"],
    (f) => ["add", f, "slot", "x"],
    (f) => ["replace", f, "slot.count"],
    (f) => ["edit", f, "slot.count", "{"],
    (f) => ["list", f, "bogus"],
  ];

  it.each(CASES.map((argv) => [argv("app.kumiki", ".").join(" "), argv] as const))(
    "kumiki %s exits 2 without looking for the file",
    SPAWN,
    (_label, argv) => {
      const at = tempDir();
      const { stderr, code } = runCli(argv(join(at, "app.kumiki"), at));
      expect(code).toBe(2);
      expect(stderr).not.toContain("not found");
      expect(readdirSync(at)).toEqual([]);
    },
  );
});
