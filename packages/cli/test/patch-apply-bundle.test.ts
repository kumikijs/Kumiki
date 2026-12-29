import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  describeBundle,
  patchApply,
  patchApplyFile,
  patchRevert,
  readOpLog,
  replaceDef,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { APP_A, read, seed } from "./helpers/files.ts";
import { logPath } from "./helpers/op-log.ts";

const COUNTER = `slot n : Int = 0
reducer inc on=ui.click(B) do= n := n + 1
tile B = button(text="go")
tile App = column(B, text(n.show))
${APP_A}`;

const toBool = { op: "replace", layer: "slot", name: "n", body: "Bool = false" };
const toggle = {
  op: "replace",
  layer: "reducer",
  name: "inc",
  body: "on=ui.click(B) do= n := not n",
};

/** The lines of the refusal `patchApply` answers `ops` with, on a file it must leave as it was. */
function refusal(source: string, ops: readonly unknown[]): string[] {
  const file = seed(source);
  let said: unknown;
  try {
    patchApply(file, ops);
  } catch (e) {
    said = e;
  }
  expect(read(file)).toBe(source);
  expect(existsSync(logPath(file))).toBe(false);
  return (said as Error).message.split("\n");
}

describe("a bundle is validated once, after its last op", () => {
  it.each([
    ["the slot first", [toBool, toggle]],
    ["the reducer first", [toggle, toBool]],
  ])("changes a slot's type and the reducer that writes it, %s", (_, ops) => {
    const file = seed(COUNTER);
    const { edits, remaining } = patchApply(file, ops);
    expect(remaining).toEqual([]);
    expect(read(file)).toBe(
      COUNTER.replace("Int = 0", "Bool = false").replace("n := n + 1", "n := not n"),
    );
    expect(readOpLog(file).map((e) => e["op-id"])).toEqual(edits.map((e) => e.opId));
  });

  it("logs each op as the parent of the next, so each can be reverted on its own", () => {
    const file = seed(COUNTER);
    patchApply(file, [
      { op: "add", layer: "slot", name: "a", body: "Int = 1" },
      { op: "replace", layer: "slot", name: "a", body: "Int = 2" },
    ]);
    const [add, replace] = readOpLog(file);
    expect(add?.["parent-ops"]).toEqual([]);
    expect(replace?.["parent-ops"]).toEqual([add?.["op-id"]]);
    patchRevert(file, replace?.["op-id"] ?? "");
    expect(read(file)).toContain("slot a : Int = 1\n");
  });

  it("sees each op as the ones before it leave the program", () => {
    const file = seed(COUNTER);
    patchApply(file, [
      { op: "add", layer: "slot", name: "step", body: "Int = nope" },
      { op: "rename", layer: "slot", name: "step", newName: "stride" },
      { op: "edit", layer: "slot", name: "stride", patch: { find: "nope", replace: "2" } },
      { op: "edit", layer: "reducer", name: "inc", patch: { find: "+ 1", replace: "+ stride" } },
      { op: "remove", layer: "app", name: "A" },
    ]);
    expect(read(file)).toContain("n := n + stride");
    expect(read(file)).toContain("slot stride : Int = 2");
    expect(read(file)).not.toContain("app A");
  });

  it("does nothing for no ops", () => {
    const file = seed(COUNTER);
    expect(patchApply(file, [])).toEqual({ edits: [], remaining: [] });
    expect(existsSync(logPath(file))).toBe(false);
  });
});

describe("a bundle that is refused names the ops at fault", () => {
  it("names the one after which the error is there", () => {
    const lines = refusal(COUNTER, [
      { op: "add", layer: "slot", name: "other", body: "Int = 0" },
      toBool,
    ]);
    expect(lines[0]).toMatch(/^patch apply rejected: Validation failed: it would add \d errors?;/);
    expect(lines.slice(1)).not.toEqual([]);
    for (const line of lines.slice(1)) {
      expect(line).toMatch(/^ {2}new: E\d{4} at \d+:\d+ in \S+: .* \[op 2 \(replace slot\.n\)\]$/);
    }
  });

  it("names the one that last wrote the definition too, under the name a later op gives it", () => {
    const lines = refusal(COUNTER, [
      toBool,
      { ...toggle, body: "on=ui.click(B) do= n := n + 2" },
      { op: "rename", layer: "reducer", name: "inc", newName: "flip" },
    ]);
    const inReducer = lines.filter((l) => l.includes(" in reducer.flip: "));
    expect(inReducer).not.toEqual([]);
    for (const line of inReducer) {
      expect(line).toContain("[op 1 (replace slot.n), op 3 (rename reducer.inc)]");
    }
  });

  it.each<[string, readonly unknown[], string]>([
    [
      "a definition that is not there",
      [toBool, { ...toBool, name: "missing" }],
      'op 2 (replace slot.missing): Definition "slot.missing" not found',
    ],
    [
      "text that does not parse",
      [{ ...toBool, body: "Bool = = false" }],
      "op 1 (replace slot.n): replace rejected: Parse/lex failed: ",
    ],
    [
      "text that swallows another definition",
      [{ ...toBool, body: 'Text = """' }],
      "op 1 (replace slot.n): replace rejected: ",
    ],
    ["a name for an op", ["replace"], "op 1: it is not an op object"],
    ["an op of no kind", [{ layer: "slot", name: "n" }], "op 1: `op` must be a string"],
    [
      "an op of a kind there is not",
      [{ op: "move", layer: "slot", name: "n" }],
      'op 1 (move slot.n): unknown op kind "move" (add, replace, edit, rename, remove)',
    ],
    [
      "a replace with no body",
      [{ op: "replace", layer: "slot", name: "n" }],
      "op 1 (replace slot.n): replace op missing body",
    ],
    [
      "a body that is not text",
      [{ ...toBool, body: 3 }],
      "op 1 (replace slot.n): `body` must be a string",
    ],
  ])("refuses %s, by its place in the bundle", (_, ops, message) => {
    expect(refusal(COUNTER, ops)[0]).toContain(`patch apply rejected: ${message}`);
  });
});

const TWO_WRONG = `slot a : Int = "x"
slot b : Int = "y"
tile App = column(text(a.show), text(b.show))
${APP_A}`;

describe("a bundle on a program that has errors", () => {
  it("may leave the ones that were there, and lists them", () => {
    const file = seed(TWO_WRONG);
    const report = patchApply(file, [{ op: "replace", layer: "slot", name: "a", body: "Int = 1" }]);
    expect(describeBundle(report).split("\n")).toEqual([
      `applied 1 ops: ${report.edits[0]?.opId}`,
      expect.stringMatching(/^ {2}already there: E0201 at 2:\d+ in slot\.b: /),
    ]);
  });
});

it("reads a bundle that starts with a byte order mark", () => {
  const file = seed(COUNTER);
  const ops = `${file}.ops`;
  writeFileSync(ops, `\uFEFF${JSON.stringify(toBool)}\n${JSON.stringify(toggle)}\n`);
  expect(patchApplyFile(file, ops).edits).toHaveLength(2);
});

it("kumiki patch revert lists the errors that are there still", SPAWN, () => {
  const file = seed(TWO_WRONG);
  const { opId } = replaceDef(file, "slot.a", "Int = 1");
  const { stdout, code } = runCli(["patch", "revert", file, opId]);
  expect(code).toBe(1);
  expect(stdout).toBe("");
  const other = replaceDef(file, "slot.b", 'Int = "z"').opId;
  expect(runCli(["patch", "revert", file, other]).stdout.split("\n")).toEqual([
    expect.stringMatching(new RegExp(`^reverted ${other} {2}\\(op_\\w+\\)$`)),
    expect.stringMatching(/^ {2}already there: E0201 at 2:16 in slot\.b: /),
    "",
  ]);
});

it("kumiki patch apply reads the bundle from a file, and says which line is no JSON", SPAWN, () => {
  const file = seed(COUNTER);
  const ops = `${file}.ops`;
  writeFileSync(ops, `${JSON.stringify(toBool)}\n\n${JSON.stringify(toggle)}\n`);
  const applied = runCli(["patch", "apply", file, ops]);
  expect(applied.stdout).toMatch(/^applied 2 ops: op_\w+, op_\w+\n$/);
  expect(applied.code).toBe(0);

  const after = readFileSync(file, "utf8");
  writeFileSync(ops, `${JSON.stringify(toggle)}\n{ "op":\n`);
  const refused = runCli(["patch", "apply", file, ops]);
  expect(refused.stderr).toContain(`patch apply rejected: line 2 of ${ops} is not valid JSON`);
  expect(refused.code).toBe(1);
  expect(readFileSync(file, "utf8")).toBe(after);
});
