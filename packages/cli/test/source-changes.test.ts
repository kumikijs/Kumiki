import { joinFiles } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { type SourceChange, sourceChanges } from "../src/source-changes.ts";
import { loadSource } from "../src/store.ts";

const SOURCE = "slot a : Int = 0\n\nslot b : Int = 1\n# About f.\nfn f(x: Int) -> Int =\n  x + 1\n";

const changes = (before: string, after: string): SourceChange[] =>
  sourceChanges(loadSource(before), after);

/** `before` with the lines of `edits` written in it, which has to be `after`. */
function applied(before: string, edits: SourceChange[]): string {
  const lines = before.split("\n");
  for (const { line, before: old, after } of [...edits].reverse()) {
    expect(lines.slice(line - 1, line - 1 + old.length)).toEqual(old);
    lines.splice(line - 1, old.length, ...after);
  }
  return lines.join("\n");
}

describe("the lines an edit changed", () => {
  it("are none where the text is the same", () => {
    expect(changes(SOURCE, SOURCE)).toEqual([]);
  });

  it("are each run of them, with the definitions it is in", () => {
    const after = SOURCE.replace("= 0", "= 5").replace("x + 1", "x + 2\n  + 3");

    expect(changes(SOURCE, after)).toEqual([
      {
        line: 1,
        definitions: ["slot.a"],
        before: ["slot a : Int = 0"],
        after: ["slot a : Int = 5"],
      },
      { line: 6, definitions: ["fn.f"], before: ["  x + 1"], after: ["  x + 2", "  + 3"] },
    ]);
  });

  it("name a definition that is added or removed, and none for a comment", () => {
    expect(changes(SOURCE, `${SOURCE}slot c : Int = 2\n`)).toEqual([
      { line: 7, definitions: ["slot.c"], before: [], after: ["slot c : Int = 2"] },
    ]);
    expect(changes(SOURCE, SOURCE.replace("slot b : Int = 1\n", ""))).toEqual([
      { line: 3, definitions: ["slot.b"], before: ["slot b : Int = 1"], after: [] },
    ]);
    expect(changes(SOURCE, SOURCE.replace("About f", "Adds one"))).toEqual([
      { line: 4, definitions: [], before: ["# About f."], after: ["# Adds one."] },
    ]);
  });

  it("are counted from the start of their file in a program of several", () => {
    const files = [
      { path: "a.kumiki", text: "slot a : Int = 0\nslot z : Int = 0\n" },
      { path: "b/c.kumiki", text: "\r\nslot c : Int = 0\r\n" },
    ];
    const after = files.map(({ path, text }) => ({
      path,
      text: text.replace("c : Int = 0", "c : Int = 1"),
    }));

    expect(changes(joinFiles(files), joinFiles(after))).toEqual([
      {
        file: "b/c.kumiki",
        line: 2,
        definitions: ["slot.c"],
        before: ["slot c : Int = 0"],
        after: ["slot c : Int = 1"],
      },
    ]);
  });

  it("give the text after the edit when they are written in the one before it", () => {
    let seed = 7;
    const next = (below: number): number => {
      seed = (seed * 16807) % 2147483647;
      return seed % below;
    };
    const text = (): string =>
      Array.from({ length: next(12) }, () => `# ${"abc"[next(3)]}`).join("\n");
    for (let n = 0; n < 300; n++) {
      const [before, after] = [text(), text()];
      if (before === "" || after === "") continue;
      expect(applied(before, changes(before, after))).toBe(after);
    }
  });
});
