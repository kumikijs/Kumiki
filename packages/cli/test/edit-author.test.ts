import {
  addDef,
  applyFixPlan,
  editDef,
  lockDef,
  patchApply,
  patchRevert,
  patchRevertAll,
  readOpLog,
  removeDef,
  renameDef,
  replaceDef,
  runFixFromTest,
  type WriteOptions,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { read, seed } from "./helpers/files.ts";
import { asAgent, lastOp } from "./helpers/op-log.ts";

const SOURCE = "slot a : Int = 0\nslot b : Int = 1\n";
const add = (file: string, by: WriteOptions): string =>
  addDef(file, "slot", "c", "Int = 2", by).opId;

describe("the agent of an edit", () => {
  it.each<[string, (file: string, by: WriteOptions) => unknown]>([
    ["add", add],
    ["replace", (f, by) => replaceDef(f, "slot.a", "Int = 5", by)],
    ["edit", (f, by) => editDef(f, "slot.a", { find: "0", replace: "5" }, by)],
    ["rename", (f, by) => renameDef(f, "slot.a", "z", by)],
    ["remove", (f, by) => removeDef(f, "slot.a", false, by)],
    [
      "patch apply",
      (f, by) => patchApply(f, [{ op: "rename", layer: "slot", name: "a", newName: "z" }], by),
    ],
    ["patch revert", (f, by) => patchRevert(f, add(f, {}), by)],
    [
      "patch revert of several",
      (f, by) => patchRevertAll(f, [add(f, {}), replaceDef(f, "slot.a", "Int = 5").opId], by),
    ],
  ])("is the author %s is given, over the one of the environment", (_, run) => {
    asAgent("agent:b");
    const file = seed(SOURCE);
    run(file, { author: "agent:a" });
    expect(lastOp(file).author).toBe("agent:a");

    const locked = seed(SOURCE);
    lockDef(locked, "agent:a", "slot.*");
    const before = read(locked);
    expect(() => run(locked, { author: "agent:c" })).toThrowError(
      'is locked by agent:a (pattern "slot.*"). Ask agent:a to unlock it, or edit another definition.',
    );
    expect(read(locked)).toBe(before);
  });

  it("is the environment's without one, and agent:local without either", () => {
    const file = seed(SOURCE);
    add(file, {});
    asAgent("agent:b");
    replaceDef(file, "slot.c", "Int = 3");

    expect(readOpLog(file).map((op) => op.author)).toEqual(["agent:local", "agent:b"]);
  });

  it("is asked of fix as well", async () => {
    const file = seed("slot count : Int = 0\ntile App = text(cout)\n");
    lockDef(file, "agent:a", "tile.*");

    expect(applyFixPlan(file, undefined, [], "agent:b").blocked?.reason).toBe("locked");
    expect(await runFixFromTest(file, "t", true, [], { author: "agent:b" })).toMatchObject({
      blocked: { reason: "locked" },
    });
    expect(applyFixPlan(file, undefined, [], "agent:a").applied).toBe(1);
  });
});

describe("--author", () => {
  it("names the agent of an edit, so that the owner of a lock can make it", SPAWN, () => {
    const file = seed(SOURCE);
    expect(runCli(["lock", file, "agent-1", "slot.*"]).code).toBe(0);
    const rename = ["rename", file, "slot.a", "z"];

    const other = runCli(rename);
    expect(other).toMatchObject({
      code: 1,
      stderr: `Error: lock violation: slot.a is locked by agent-1 (pattern "slot.*"). Ask agent-1 to unlock it, or edit another definition.\n`,
    });
    expect(runCli([...rename, "--author", "agent-1"]).code).toBe(0);
    expect(lastOp(file).author).toBe("agent-1");
  });

  it("is refused without a name", SPAWN, () => {
    const file = seed(SOURCE);

    const { code, stderr } = runCli(["remove", file, "slot.a", "--author", ""]);

    expect([code, stderr.split("\n")[0]]).toEqual([
      2,
      expect.stringMatching(/^Usage: kumiki remove/),
    ]);
    expect(read(file)).toBe(SOURCE);
  });

  it("is what the help of lock names", SPAWN, () => {
    const { stdout } = runCli(["lock", "--help"]);

    expect(stdout.replace(/\s+/g, " ")).toContain(
      "made by the agent its --author names; without one, by the agent the environment variable KUMIKI_AUTHOR names, or by agent:local.",
    );
  });
});
