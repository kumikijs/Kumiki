import {
  addDef,
  load,
  patchApplyFile,
  patchRevert,
  readOpLog,
  removeDef,
  renameDef,
  replaceDef,
  viewDef,
  viewHistory,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { seed as seedFile, seedLines } from "./helpers/files.ts";
import { rewriteLogEntry, snapshot } from "./helpers/op-log.ts";

const seed = (source: string): string => seedFile(source, "h.kumiki");
const view = (file: string, qname: string): string | null => viewDef(load(file), qname);
const undoes = (file: string, opId: string): string | undefined =>
  readOpLog(file).find((e) => e["op-id"] === opId)?.reverts;

const COUNT = "slot a : Int = 0\nslot count : Int = 0\n";

/** `slot.count` replaced, removed, and put back by reverting the remove. */
function restored() {
  const file = seed(COUNT);
  const { opId: replace } = replaceDef(file, "slot.count", "Int = 1");
  const { opId: remove } = removeDef(file, "slot.count", false);
  const restore = patchRevert(file, remove).opId;
  return { file, replace, remove, restore };
}

describe("a definition put back by reverting its remove", () => {
  it("is the one the ops before the remove were made on", () => {
    const { file, replace } = restored();
    patchRevert(file, replace);
    expect(view(file, "slot.count")).toBe("slot count : Int = 0");
  });

  it("is reached by undoing every op, the last one first", () => {
    const file = seed("slot a : Int = 0\n");
    const add = addDef(file, "slot", "count", "Int = 1").opId;
    const { opId: replace } = replaceDef(file, "slot.count", "Int = 2");
    const rename = renameDef(file, "slot.count", "total").opId;
    const { opId: remove } = removeDef(file, "slot.total", false);

    patchRevert(file, remove);
    expect(view(file, "slot.total")).toBe("slot total : Int = 2");
    patchRevert(file, rename);
    expect(view(file, "slot.count")).toBe("slot count : Int = 2");
    patchRevert(file, replace);
    expect(view(file, "slot.count")).toBe("slot count : Int = 1");
    patchRevert(file, add);
    expect(load(file).defs.map((d) => d.name)).toEqual(["a"]);
  });

  it("is followed under a name it was given after it came back", () => {
    const { file, replace } = restored();
    renameDef(file, "slot.count", "total");
    addDef(file, "slot", "count", "Int = 99");
    patchRevert(file, replace);
    expect(view(file, "slot.total")).toBe("slot total : Int = 0");
    expect(view(file, "slot.count")).toBe("slot count : Int = 99");
  });

  it("is followed through a remove and a restore that were themselves undone", () => {
    const { file, replace, restore } = restored();
    const removedAgain = patchRevert(file, restore).opId;
    patchRevert(file, removedAgain);
    patchRevert(file, replace);
    expect(view(file, "slot.count")).toBe("slot count : Int = 0");
  });

  describe("whose remove was undone twice", () => {
    /** The remove undone again, once what it put back the first time is `slot.total`. */
    function restoredTwice() {
      const { file, replace, remove } = restored();
      renameDef(file, "slot.count", "total");
      return { file, replace, second: patchRevert(file, remove).opId };
    }

    it("is the latest one put back while that one is in the file", () => {
      const { file, replace } = restoredTwice();
      patchRevert(file, replace);
      expect(view(file, "slot.count")).toBe("slot count : Int = 0");
      expect(view(file, "slot.total")).toBe("slot total : Int = 1");
    });

    it("is the one put back before it once that one is gone", () => {
      const { file, replace, second } = restoredTwice();
      patchRevert(file, second);
      patchRevert(file, replace);
      expect(view(file, "slot.total")).toBe("slot total : Int = 0");
    });

    it("is ended by what took the latest one once every one is gone", () => {
      const { file, replace, second } = restoredTwice();
      const undone = patchRevert(file, second).opId;
      removeDef(file, "slot.total", false);
      expect(() => patchRevert(file, replace)).toThrowError(
        `patch revert: ${replace} replaced slot.count, which is no longer in the program: ${undone} removed slot.count; nothing was written`,
      );
    });

    it("is found though the second remove was the one undone twice", () => {
      const { file, replace, remove } = restored();
      const { opId: removeAgain } = removeDef(file, "slot.count", false);
      const third = patchRevert(file, remove).opId;
      patchRevert(file, third);
      patchRevert(file, removeAgain);
      patchRevert(file, replace);
      expect(view(file, "slot.count")).toBe("slot count : Int = 0");
    });
  });

  it("is told from one that had its name while it was gone", () => {
    const file = seed(COUNT);
    const { opId: replace } = replaceDef(file, "slot.count", "Int = 1");
    const { opId: remove } = removeDef(file, "slot.count", false);
    addDef(file, "slot", "count", "Int = 99");
    const { opId: onOther } = replaceDef(file, "slot.count", "Int = 100");
    const { opId: removeOther } = removeDef(file, "slot.count", false);
    patchRevert(file, remove);
    const before = snapshot(file);

    expect(() => patchRevert(file, onOther)).toThrowError(
      `patch revert: ${onOther} replaced slot.count, which is no longer in the program: ${removeOther} removed slot.count; nothing was written`,
    );
    expect(snapshot(file)).toEqual(before);
    patchRevert(file, replace);
    expect(view(file, "slot.count")).toBe("slot count : Int = 0");
  });

  it("is refused once a later remove, not undone, took it", () => {
    const { file, replace } = restored();
    const { opId: again } = removeDef(file, "slot.count", false);
    const before = snapshot(file);

    expect(() => patchRevert(file, replace)).toThrowError(
      `patch revert: ${replace} replaced slot.count, which is no longer in the program: ${again} removed slot.count; nothing was written`,
    );
    expect(snapshot(file)).toEqual(before);
  });

  it("is another definition when the log does not say what put it back, as earlier versions wrote", () => {
    const { file, replace, remove, restore } = restored();
    rewriteLogEntry(file, restore, (e) => {
      delete e.reverts;
    });
    const before = snapshot(file);

    expect(() => patchRevert(file, replace)).toThrowError(
      `patch revert: ${replace} replaced slot.count, which is no longer in the program: ${remove} removed slot.count; nothing was written`,
    );
    expect(snapshot(file)).toEqual(before);
  });

  it("is another definition when the log line of its remove has no op id", () => {
    const file = seed(COUNT);
    const { opId: replace } = replaceDef(file, "slot.count", "Int = 1");
    const { opId: remove } = removeDef(file, "slot.count", false);
    addDef(file, "slot", "count", "Int = 99");
    rewriteLogEntry(file, remove, (e) => {
      delete e["op-id"];
    });
    expect(() => patchRevert(file, replace)).toThrowError(/which is no longer in the program/);
    expect(view(file, "slot.count")).toBe("slot count : Int = 99");
  });

  it("is each member of a cascade the revert put back", () => {
    const file = seed(`${COUNT}tile Show = text(count.show)\n`);
    const { opId: onTile } = replaceDef(file, "tile.Show", 'text("n " + count.show)');
    const { opId: remove } = removeDef(file, "slot.count", true);
    patchRevert(file, remove);
    patchRevert(file, onTile);
    expect(view(file, "tile.Show")).toBe("tile Show = text(count.show)");
  });

  it("keeps the history it had before the remove", () => {
    const file = seed("slot a : Int = 0\n");
    const add = addDef(file, "slot", "count", "Int = 1").opId;
    const rename = renameDef(file, "slot.count", "total").opId;
    const { opId: remove } = removeDef(file, "slot.total", false);
    const restore = patchRevert(file, remove).opId;
    expect(viewHistory(file, "slot.total").map((e) => e["op-id"])).toEqual([
      add,
      rename,
      remove,
      restore,
    ]);
  });
});

describe("the op a revert logs", () => {
  it("names the op it undoes, whichever kind that was", () => {
    const file = seed(COUNT);
    const added = addDef(file, "slot", "b", "Int = 1").opId;
    const { opId: replaced } = replaceDef(file, "slot.b", "Int = 2");
    const renamed = renameDef(file, "slot.b", "c").opId;
    const { opId: removed } = removeDef(file, "slot.c", false);
    expect(readOpLog(file).every((e) => e.reverts === undefined)).toBe(true);

    for (const op of [removed, renamed, replaced, added]) {
      expect(undoes(file, patchRevert(file, op).opId)).toBe(op);
    }
  });

  it("names it when the log holds bodies alone, as earlier versions wrote", () => {
    const file = seed(COUNT);
    const { opId: replace } = replaceDef(file, "slot.count", "Int = 1");
    rewriteLogEntry(file, replace, (e) => {
      e.prev = "Int = 0";
    });
    const { opId: remove } = removeDef(file, "slot.count", false);
    rewriteLogEntry(file, remove, (e) => {
      e.bodies = [{ layer: "slot", name: "count", body: "Int = 1" }];
    });
    expect(undoes(file, patchRevert(file, remove).opId)).toBe(remove);
    expect(undoes(file, patchRevert(file, replace).opId)).toBe(replace);
  });

  it("does not name one of another log when it is applied from a patch file", () => {
    const { file, remove } = restored();
    const target = seed(COUNT);
    const ops = seedLines(
      readOpLog(file).map((e) => JSON.stringify(e)),
      "ops.jsonl",
    );

    patchApplyFile(target, ops);

    expect(undoes(file, readOpLog(file).at(-1)?.["op-id"] ?? "")).toBe(remove);
    expect(readOpLog(target)).toHaveLength(3);
    expect(readOpLog(target).every((e) => e.reverts === undefined)).toBe(true);
  });

  it("is an error in the log when it names no op id", () => {
    const { file, restore } = restored();
    rewriteLogEntry(file, restore, (e) => {
      e.reverts = 3;
    });
    expect(() => readOpLog(file)).toThrowError(/:3: `reverts` must be an op id/);
  });
});
