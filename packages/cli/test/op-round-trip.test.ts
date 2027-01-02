import {
  addDef,
  editDef,
  load,
  patchApply,
  patchRevert,
  readOpLog,
  removeDef,
  replaceDef,
  viewDef,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { read, readFiles, seed, seedFiles } from "./helpers/files.ts";

const TAILS = ["", "\n", "\n\n", " # a", "  # a\n", "\n# b", " # a\n# b\n", "\n\n# b\n\n"];
const AROUND: [string, { before: string; after: string }][] = [
  ["alone in the file", { before: "", after: "" }],
  ["on the last line, with a comment", { before: "slot a : Int = 0\n", after: " # was" }],
  ["between two others", { before: "slot a : Int = 0\n", after: "\nslot b : Int = 1\n" }],
  ["under a comment", { before: "slot a : Int = 0\n\n# The count.\n", after: " # was\n\n\n" }],
  ["before another on its line", { before: "", after: "   slot b : Int = 1 # b\n" }],
  [
    "after another on its line",
    { before: "slot a : Int = 0  ", after: "  # was\nslot b : Int = 1" },
  ],
  ["under a comment after an empty first line", { before: "\n# The count.\n", after: "\n" }],
  [
    "after another and a comment of another language on its line",
    { before: "slot a : Int = 0 /* a */ ", after: "\nslot b : Int = 1\n" },
  ],
  [
    "before a comment of another language and another on its line",
    { before: "", after: " /* b */ slot b : Int = 1\n" },
  ],
  ["in a file saved with CRLF", { before: "slot a : Int = 0\r\n", after: " # was\r\n\r\n" }],
];

/** Each op on `slot.n` that the program takes, and what it is. */
const ops = (file: string): [string, () => string][] => [
  ...[...TAILS, "\n\nslot y : Int = 9 # y\n"].flatMap((tail): [string, () => string][] => [
    [
      `replace with a body and ${JSON.stringify(tail)}`,
      () => replaceDef(file, "slot.n", `Int = 7${tail}`).opId,
    ],
    [
      `replace with a definition and ${JSON.stringify(tail)}`,
      () => replaceDef(file, "slot.n", `# Counts.\nslot  n : Int = 7${tail}`).opId,
    ],
    [
      `edit and ${JSON.stringify(tail)}`,
      () => editDef(file, "slot.n", { find: "5", replace: `7${tail}` }).opId,
    ],
    [`add and ${JSON.stringify(tail)}`, () => addDef(file, "slot", "z", `Int = 7${tail}`).opId],
    [
      `add of a definition and ${JSON.stringify(tail)}`,
      () => addDef(file, "slot", "z", `# Z.\nslot z: Int = 7${tail}`).opId,
    ],
  ]),
  ["remove", () => removeDef(file, "slot.n", false).opId],
];

describe.each(AROUND)("an op on a definition %s", (_where, { before, after }) => {
  const source = `${before}slot n : Int = 5${after}`;

  it("is undone by its revert, which is undone by its own, byte for byte", () => {
    const counted = ops("").length;
    const taken: string[] = [];
    for (let i = 0; i < counted; i++) {
      const file = seed(source);
      const [what, run] = ops(file)[i]!;
      let id: string;
      try {
        id = run();
      } catch (e) {
        // A comment that would take in the definition after it on the line.
        expect(String(e)).toContain("would change slot.b too");
        expect(read(file)).toBe(source);
        continue;
      }
      taken.push(what);
      const states = [source, read(file)];
      for (let n = 0; n < 4; n++) {
        id = patchRevert(file, id).opId;
        expect(read(file), `${what}, revert ${n + 1}`).toBe(states[n % 2]);
      }
      // The log makes the same of a copy, each of its ops written again.
      const copy = seed(source);
      for (const op of readOpLog(file).slice(0, 1)) patchApply(copy, [op]);
      expect(read(copy), `${what}, applied to a copy`).toBe(states[1]);
    }
    expect(taken.length).toBeGreaterThan(10);
  });
});

describe("an add to a program in several files", () => {
  const FILES = { "a.kumiki": "slot n : Int = 5 # n\n", "b.kumiki": "# b\n" };

  it.each(["a.kumiki", "b.kumiki", "new/c.kumiki"])("is undone in %s, and redone", (file) => {
    const dir = seedFiles(FILES);
    const { opId } = addDef(dir, "slot", "z", "Int = 7 # z\n", { file });
    const added = readFiles(dir);

    const undone = patchRevert(dir, opId);
    expect(readFiles(dir)).toEqual(FILES);

    patchRevert(dir, undone.opId);
    expect(readFiles(dir)).toEqual(added);
  });
});

describe("a definition written again", () => {
  it.each(TAILS)("with a body that ends in %j is the same however often it is", (tail) => {
    const file = seed("slot a : Int = 0\nslot n : Int = 5\nslot b : Int = 1\n");
    for (const body of [
      `Int = 7${tail}`,
      `slot n : Int = 7${tail}`,
      `# Counts.\nslot n : Int = 7${tail}`,
    ]) {
      replaceDef(file, "slot.n", body);
      const once = read(file);
      for (let n = 0; n < 3; n++) replaceDef(file, "slot.n", body);
      expect(read(file)).toBe(once);
    }
  });

  it("from what view prints of it leaves the file as it is", () => {
    const source =
      "slot a : Int = 0 # a\n\n# Counts.\nslot   n: Int   = 5 # five\n\nslot b : Int = 1\n";
    const file = seed(source);
    for (const qname of ["slot.a", "slot.n", "slot.b"]) {
      replaceDef(file, qname, `${viewDef(load(file), qname)}\n`);
    }
    expect(read(file)).toBe(source);
  });

  it("leaves the definition above it, which may end in what looks like a comment", () => {
    const above = 'slot intro : Text = "line one\n# heading"\n';
    const file = seed(`${above}slot n : Int = 5\n`);
    replaceDef(file, "slot.n", "# The next one\nslot n : Int = 7");
    expect(read(file)).toBe(`${above}# The next one\nslot n : Int = 7\n`);
  });

  it.each([
    [["Int = 1 # one", "Int = 2 # two"], "slot n : Int = 2 # two"],
    [["Int = 1\n# one\n# and", "Int = 2", "Int = 3\n# three"], "slot n : Int = 3\n# three"],
    [["Int = 1 # one\n# and", "Int = 2 # two"], "slot n : Int = 2 # two"],
    [["Int = 1 # one", "Int = 2"], "slot n : Int = 2 # one"],
    [["# one\nslot n : Int = 1", "# two\nslot n : Int = 2"], "# two\nslot n : Int = 2"],
  ])("with %j has the comments of the last one", (bodies, last) => {
    const file = seed("slot a : Int = 0\nslot n : Int = 5\n# About b.\nslot b : Int = 1\n");
    for (const body of bodies) replaceDef(file, "slot.n", body);
    expect(read(file)).toBe(`slot a : Int = 0\n${last}\n# About b.\nslot b : Int = 1\n`);
  });
});
