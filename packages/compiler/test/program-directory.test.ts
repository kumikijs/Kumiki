import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { splitFiles } from "@kumikijs/compiler";
import {
  isProgramDirectory,
  nodeEpisodeLogReader,
  programFilePaths,
  readProgram,
  resolveCapabilityManifest,
} from "@kumikijs/compiler/node";
import { describe, expect, it } from "vitest";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

/** A directory holding `files`, each by its path from there. */
function directory(files: Record<string, string>): string {
  const dir = mkdtempSync(join(TMP, "dir-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

describe("isProgramDirectory", () => {
  it.each([
    ["a directory whose name ends in .kumiki", "app.kumiki", true],
    ["another directory", "src", false],
    ["a .kumiki file", "one.kumiki", false],
    ["a path nothing is at", "none.kumiki", false],
  ])("answers for %s", (_what, name, expected) => {
    const dir = directory({ "app.kumiki/a.kumiki": "", "src/a.kumiki": "", "one.kumiki": "" });
    expect(isProgramDirectory(join(dir, name))).toBe(expected);
  });
});

describe("a program directory on the disk", () => {
  const FILES = {
    "app.kumiki/tasks.kumiki": "slot tasks : Int = 0\n",
    "app.kumiki/view/list.kumiki": "tile List = text(tasks)\n",
    "app.kumiki/view/list.scenario.json": "{}",
    "app.kumiki/README.md": "# App\n",
    "app.kumiki/logs/run.jsonl": "{}\n",
  };

  it("has the .kumiki files in it at any depth, and no other file", () => {
    const program = join(directory(FILES), "app.kumiki");
    expect(programFilePaths(program).sort()).toEqual(["tasks.kumiki", "view/list.kumiki"]);
    expect(splitFiles(readProgram(program))).toEqual([
      { path: "tasks.kumiki", text: "slot tasks : Int = 0\n" },
      { path: "view/list.kumiki", text: "tile List = text(tasks)\n" },
    ]);
  });

  it("reads a program that is one file as that file's text", () => {
    const file = join(directory(FILES), "app.kumiki/tasks.kumiki");
    expect(readProgram(file)).toBe("slot tasks : Int = 0\n");
  });

  it("reads the episode log a test names from the directory", () => {
    const program = join(directory(FILES), "app.kumiki");
    expect(nodeEpisodeLogReader(program)("logs/run.jsonl")).toBe("{}\n");
  });

  it.each([
    ["in the directory", "app.kumiki/kumiki.caps.json"],
    ["beside it", "kumiki.caps.json"],
  ])("takes the capabilities of a manifest %s", (_where, path) => {
    const dir = directory({ ...FILES, [path]: '{"capabilities": ["telemetry.track"]}' });
    expect(resolveCapabilityManifest(join(dir, "app.kumiki"))).toMatchObject({
      manifestPath: join(dir, path),
      capabilities: ["telemetry.track"],
    });
  });
});
