import {
  describeEdit,
  lockDef,
  patchApplyFile,
  patchRevert,
  readOpLog,
  removeDef,
  removeDefs,
  viewHistory,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { read, seed as seedFile } from "./helpers/files.ts";
import { logPath } from "./helpers/op-log.ts";

/** `reducer.go` and `tile.B` name each other; `shown` goes into `tile.App`. */
const source = (shown: string): string => `slot n : Int = 0

# The handler and its button.
reducer go on=ui.click(B) do= n := n + 1
tile B = button(text="go", onClick=go)

tile App = column(${shown})
`;
const APART = source("text(n.show)");
const SHOWN = source("B, text(n.show)");
const PAIR = ["reducer.go", "tile.B"] as const;

const seed = (text: string): string => seedFile(text, "r.kumiki");

const expectUntouched = (file: string, text: string): void => {
  expect(read(file)).toBe(text);
  expect(readOpLog(file)).toEqual([]);
};

describe("removing several definitions as one op", () => {
  it.each(PAIR)("is what %s needs, which alone is refused for the other's reference", (qname) => {
    expect(() => removeDef(seed(APART), qname, false)).toThrowError(
      /Name what refers to it in the same remove, or re-run with --cascade\.$/,
    );
  });

  it("takes the named definitions, which may reference each other", () => {
    const file = seed(APART);

    const report = removeDefs(file, PAIR, false);

    expect(report).toMatchObject({ qname: "reducer.go", removed: PAIR, cascaded: [] });
    expect(describeEdit(report)).toBe(`removed reducer.go, tile.B  (${report.opId})`);
    expect(read(file)).toBe(
      "slot n : Int = 0\n\n# The handler and its button.\n\ntile App = column(text(n.show))\n",
    );
    expect(readOpLog(file)).toMatchObject([
      { "op-id": report.opId, op: "remove", cascade: false, removed: PAIR },
    ]);
  });

  it("is refused for a reference from outside them, which it names", () => {
    const file = seed(SHOWN);

    expect(() => removeDefs(file, PAIR, false)).toThrowError(
      "Cannot remove reducer.go, tile.B: 1 references (tile.App:7). Name what refers to it in the same remove, or re-run with --cascade.",
    );

    expectUntouched(file, SHOWN);
  });

  it("takes what refers to any of them with a cascade", () => {
    const report = removeDefs(seed(SHOWN), PAIR, true);

    expect(report).toMatchObject({ removed: [...PAIR, "tile.App"], cascaded: ["tile.App"] });
  });

  it("takes a definition named twice once", () => {
    expect(removeDefs(seed(APART), [...PAIR, "reducer.go"], false).removed).toEqual(PAIR);
  });

  it.each<[string, readonly string[], (file: string) => void, RegExp]>([
    ["one is not in the file", ["tile.App", "slot.gone"], () => {}, /"slot\.gone" not found/],
    [
      "one is another agent's",
      PAIR,
      (file) => lockDef(file, "agent:other", "tile.B"),
      /lock violation: tile\.B/,
    ],
    ["none is named", [], () => {}, /no definition is named/],
  ])("removes nothing when %s", (_, qnames, prepare, message) => {
    const file = seed(APART);
    prepare(file);

    expect(() => removeDefs(file, qnames, false)).toThrowError(message);

    expectUntouched(file, APART);
  });

  it("is undone as one op, and so is the undo", () => {
    const file = seed(APART);
    const { opId } = removeDefs(file, PAIR, false);
    const removed = read(file);

    const restore = patchRevert(file, opId).opId;
    expect(read(file)).toBe(APART);

    patchRevert(file, restore);
    expect(read(file)).toBe(removed);
  });

  it("is in the history of each", () => {
    const file = seed(APART);
    const { opId } = removeDefs(file, PAIR, false);

    for (const q of PAIR) {
      expect(viewHistory(file, q).map((e) => e["op-id"])).toEqual([opId]);
    }
  });

  it("can be applied to another copy as a patch", () => {
    const file = seed(APART);
    removeDefs(file, PAIR, false);
    const copy = seed(APART);

    patchApplyFile(copy, logPath(file));

    expect(read(copy)).toBe(read(file));
  });

  it("is what `kumiki remove` does with several names", SPAWN, () => {
    const file = seed(APART);

    const { out, code } = runCli(["remove", file, ...PAIR]);

    expect(code).toBe(0);
    expect(out).toMatch(/^removed reducer\.go, tile\.B {2}\(op_\w+\)$/m);
  });
});
