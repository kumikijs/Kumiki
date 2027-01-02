import { readFileSync, statSync, writeFileSync } from "node:fs";
import { patchApplyFile } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { seed } from "./helpers/files.ts";

/** With an `é` in Latin-1: a byte that is not UTF-8, so text decoded and written again holds another. */
const COMMENT = Buffer.from("# caf\xe9\n", "latin1");
const LOGGED = Buffer.from(
  '{"op":"add","layer":"slot","name":"a","body":"Int = 0 # caf\xe9","op-id":"op_1"}\n',
  "latin1",
);

/** A source file of that comment and `source`, its op log, and the ops to apply. */
function given(source: string, ops: readonly object[]) {
  const file = seed("");
  const log = `${file}.kumiki-ops.jsonl`;
  writeFileSync(file, Buffer.concat([COMMENT, Buffer.from(source)]));
  writeFileSync(log, LOGGED);
  const bundle = seed(ops.map((op) => JSON.stringify(op)).join("\n"), "ops.jsonl");
  const state = () =>
    [file, log].map((path) => ({ bytes: readFileSync(path, "latin1"), ino: statSync(path).ino }));
  return { apply: () => patchApplyFile(file, bundle), state };
}

const setA = { op: "replace", layer: "slot", name: "a", body: "Int = 1" };

describe("patch apply that fails", () => {
  it("leaves the file and the log untouched when nothing was written", () => {
    const { apply, state } = given("slot a : Int = 0\n", [{ ...setA, body: "Int = " }]);
    const before = state();

    expect(apply).toThrowError(/^patch apply rejected: op 1 \(replace slot\.a\): /);

    expect(state()).toEqual(before);
  });

  it("leaves them untouched when a later op cannot be made", () => {
    const { apply, state } = given("slot a : Int = 0\n", [setA, { ...setA, name: "missing" }]);
    const before = state();

    expect(apply).toThrowError(
      'patch apply rejected: op 2 (replace slot.missing): Definition "slot.missing" not found',
    );

    expect(state()).toEqual(before);
  });
});
