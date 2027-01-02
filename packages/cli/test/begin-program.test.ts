import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addDef,
  describeBundle,
  describeEdit,
  lockDef,
  patchApply,
  patchRevert,
  readOpLog,
} from "@kumikijs/cli";
import { check, parseSource } from "@kumikijs/compiler";
import { readProgram } from "@kumikijs/compiler/node";
import { describe, expect, it } from "vitest";
import { beginning } from "../src/write-program.ts";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { APP_A, read, readFiles, seed, tempDir } from "./helpers/files.ts";

describe("an add to a path with no program yet", () => {
  it("begins one in a file, and says so", () => {
    const file = join(tempDir(), "app.kumiki");

    const report = addDef(file, "slot", "count", "Int = 0");

    expect(describeEdit(report)).toBe(
      `added slot.count  (${report.opId})\n  began the program ${file}`,
    );
    expect(read(file)).toBe("slot count : Int = 0\n");
    expect(describeEdit(addDef(file, "slot", "step", "Int = 1"))).toMatch(
      /^added slot\.step {2}\(\S+\)$/,
    );
  });

  it("begins one in a directory when it names a file of it", () => {
    const dir = join(tempDir(), "app.kumiki");

    addDef(dir, "slot", "count", "Int = 0", { file: "count/slots.kumiki" });

    expect(readFiles(dir)).toEqual({ "count/slots.kumiki": "slot count : Int = 0\n" });
  });

  it("leaves an empty program when it is undone", () => {
    const file = join(tempDir(), "app.kumiki");
    const { opId } = addDef(file, "slot", "count", "Int = 0");
    patchRevert(file, opId);
    expect(read(file)).toBe("");
  });

  it.each<[string, (at: string) => unknown, RegExp]>([
    [
      "a body that does not parse",
      (at) => addDef(join(at, "app.kumiki"), "slot", "n", "Int = = 0"),
      /Validation failed/,
    ],
    [
      "a body with a wrong type",
      (at) => addDef(join(at, "app.kumiki"), "slot", "n", 'Int = "a"', { file: "a/b.kumiki" }),
      /E0201/,
    ],
    [
      "a file outside the directory",
      (at) => addDef(join(at, "app.kumiki"), "slot", "n", "Int = 0", { file: "../b.kumiki" }),
      /is no file of the program/,
    ],
    [
      "a directory that is not there",
      (at) => addDef(join(at, "src", "app.kumiki"), "slot", "n", "Int = 0"),
      /cannot be created: there is no directory "\S+src"$/,
    ],
    [
      "a name that is none of a program",
      (at) => addDef(join(at, "app.txt"), "slot", "n", "Int = 0"),
      /app\.txt" not found, and only one whose name ends in "\.kumiki" is created$/,
    ],
    [
      "a bundle that opens with another op",
      (at) => patchApply(join(at, "app.kumiki"), [{ op: "remove", layer: "slot", name: "n" }]),
      /app\.kumiki" not found$/,
    ],
    [
      "a bundle whose second op fails",
      (at) =>
        patchApply(join(at, "app.kumiki"), [
          { op: "add", layer: "slot", name: "n", body: "Int = 0" },
          { op: "remove", layer: "slot", name: "m" },
        ]),
      /slot\.m/,
    ],
  ])("leaves nothing behind when it is refused for %s", (_, write, message) => {
    const at = tempDir();
    expect(() => write(at)).toThrowError(message);
    expect(readdirSync(at)).toEqual([]);
  });

  it.each<[string, boolean, (path: string) => string]>([
    ["file", false, (path) => path],
    ["directory", true, (path) => join(path, "main.kumiki")],
  ])("leaves a %s that another writer has put text in since, when it is refused", (_, inDirectory, at) => {
    const path = join(tempDir(), "app.kumiki");
    const refused = (): never => {
      writeFileSync(at(path), "slot theirs : Int = 0\n");
      throw new Error("refused");
    };
    expect(() => beginning(path, { inDirectory }, refused)).toThrowError("refused");
    expect(read(at(path))).toBe("slot theirs : Int = 0\n");
  });

  it("is refused for a new file of a program in several, which the directory is named for", () => {
    const dir = join(tempDir(), "app.kumiki");
    mkdirSync(dir);
    expect(() => addDef(join(dir, "slots.kumiki"), "slot", "n", "Int = 0")).toThrowError(
      `is one file of the program "${dir}"`,
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it("is held to a lock that was taken before the program was there", () => {
    const file = seed("", "app.kumiki");
    lockDef(file, "agent-1", "slot.*");
    expect(() => addDef(file, "slot", "n", "Int = 0", { author: "agent-2" })).toThrowError(
      "is locked by agent-1",
    );
  });

  it("writes a whole program as one bundle", () => {
    const file = join(tempDir(), "app.kumiki");
    const ops = [
      { op: "add", layer: "slot", name: "count", body: "Int = 0" },
      { op: "add", layer: "tile", name: "App", body: "= text(count.show)" },
      { op: "add", layer: "app", name: "A", body: APP_A.slice("app A".length) },
    ];

    const report = patchApply(file, ops);

    expect(describeBundle(report).split("\n")[1]).toBe(`  began the program ${file}`);
    expect(check(parseSource(readProgram(file)).program)).toEqual([]);
    expect(readOpLog(file)).toHaveLength(3);
  });

  it("is made by `kumiki add`, and by no verb that reads", SPAWN, () => {
    const file = join(tempDir(), "app.kumiki");
    expect(runCli(["add", file, "slot", "count", "Int = 0"])).toMatchObject({
      code: 0,
      stdout: expect.stringContaining(`began the program ${file}`),
    });
    expect(existsSync(file)).toBe(true);
  });
});
