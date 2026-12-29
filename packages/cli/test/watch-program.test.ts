import { renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { watchProgram } from "../src/watch-program.ts";
import { atomicWriteFileSync } from "../src/write-lock.ts";
import { seed, seedFiles, tempDir } from "./helpers/files.ts";
import { CLEAN } from "./helpers/sources.ts";

/** Longer than the quiet time that ends a save. */
const SETTLED_MS = 250;

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

/** Watch the program at `path`; `runsAfter` makes a save and says how many runs it gave. */
function watched(path: string): { runsAfter: (save: () => unknown) => Promise<number> } {
  let runs = 0;
  stops.push(watchProgram(path, () => runs++));
  return {
    runsAfter: async (save) => {
      const before = runs;
      await save();
      await vi.waitFor(() => expect(runs).toBeGreaterThan(before), { timeout: 5000 });
      await pause(SETTLED_MS);
      return runs - before;
    },
  };
}

const SAVES: [string, (file: string, text: string) => unknown][] = [
  ["writes the file in place", writeFileSync],
  ["renames a sibling over it", atomicWriteFileSync],
  [
    "moves it aside, and writes a new one",
    (file, text) => {
      renameSync(file, `${file}~`);
      writeFileSync(file, text);
    },
  ],
  [
    "removes it, and writes it a moment later",
    async (file, text) => {
      rmSync(file);
      await pause(30);
      writeFileSync(file, text);
    },
  ],
  [
    "writes it in several parts",
    async (file, text) => {
      for (const end of [10, 20, text.length]) {
        writeFileSync(file, text.slice(0, end));
        await pause(20);
      }
    },
  ],
];

describe("watching a program for its saves", () => {
  it.each(SAVES)("calls once for each save that %s", async (_, save) => {
    const file = seed(CLEAN);
    const { runsAfter } = watched(file);
    for (const n of [1, 2, 3]) {
      expect(await runsAfter(() => save(file, `${CLEAN}# ${n}\n`)), `save ${n}`).toBe(1);
    }
  });

  it("goes on when the file is away for longer than a save takes", async () => {
    const file = seed(CLEAN);
    const { runsAfter } = watched(file);
    expect(await runsAfter(() => rmSync(file))).toBe(1);
    expect(await runsAfter(() => writeFileSync(file, CLEAN))).toBe(1);
    expect(await runsAfter(() => atomicWriteFileSync(file, `${CLEAN}\n`))).toBe(1);
  });

  it("does not call for another file of the directory", async () => {
    const file = seed(CLEAN);
    let runs = 0;
    stops.push(watchProgram(file, () => runs++));
    writeFileSync(join(dirname(file), "notes.md"), "a");
    writeFileSync(`${file}.kumiki-ops.jsonl`, "{}\n");
    await pause(SETTLED_MS);
    expect(runs).toBe(0);
  });

  // Windows lets only a privileged user link to a file.
  it.skipIf(process.platform === "win32")("follows a link to the file it names", async () => {
    const file = seed(CLEAN);
    const link = join(tempDir(), "linked.kumiki");
    symlinkSync(file, link);
    const { runsAfter } = watched(link);
    expect(await runsAfter(() => atomicWriteFileSync(file, `${CLEAN}# 1\n`))).toBe(1);
    expect(await runsAfter(() => atomicWriteFileSync(file, `${CLEAN}# 2\n`))).toBe(1);
  });

  it.skipIf(process.platform === "win32")(
    "follows a link that comes to name another file",
    async () => {
      const [one, two] = [seed(CLEAN), seed(`${CLEAN}# two\n`)];
      const link = join(tempDir(), "linked.kumiki");
      symlinkSync(one, link);
      const { runsAfter } = watched(link);
      const relink = (): void => {
        symlinkSync(two, `${link}~`);
        renameSync(`${link}~`, link);
      };
      expect(await runsAfter(relink)).toBe(1);
      expect(await runsAfter(() => writeFileSync(two, `${CLEAN}# 2\n`))).toBe(1);
    },
  );

  it.skipIf(process.platform === "win32")("follows a link in a program directory", async () => {
    const shared = seed(CLEAN);
    const directory = seedFiles({ "more.kumiki": "" });
    symlinkSync(shared, join(directory, "main.kumiki"));
    const { runsAfter } = watched(directory);
    for (const n of [1, 2]) {
      expect(await runsAfter(() => atomicWriteFileSync(shared, `${CLEAN}# ${n}\n`))).toBe(1);
    }
  });

  it("goes on when the directory is away, as a checkout takes and restores it", async () => {
    const directory = seedFiles({ "main.kumiki": CLEAN, "parts/more.kumiki": "" });
    const { runsAfter } = watched(directory);
    expect(await runsAfter(() => renameSync(directory, `${directory}~`))).toBe(1);
    expect(await runsAfter(() => renameSync(`${directory}~`, directory))).toBe(1);
    const file = join(directory, "parts/more.kumiki");
    expect(await runsAfter(() => writeFileSync(file, "# 1\n"))).toBe(1);
  });

  it("begins with a file that is missing", async () => {
    const file = join(tempDir(), "app.kumiki");
    const { runsAfter } = watched(file);
    expect(await runsAfter(() => writeFileSync(file, CLEAN))).toBe(1);
  });

  it("calls once for each save of a file in a program directory", async () => {
    const directory = seedFiles({ "main.kumiki": CLEAN, "parts/more.kumiki": "" });
    const { runsAfter } = watched(directory);
    const file = join(directory, "parts/more.kumiki");
    for (const n of [1, 2]) {
      expect(await runsAfter(() => atomicWriteFileSync(file, `${CLEAN}# ${n}\n`))).toBe(1);
    }
  });

  it("calls no more once it is stopped, a save it had seen included", async () => {
    const file = seed(CLEAN);
    let runs = 0;
    const stop = watchProgram(file, () => runs++);
    atomicWriteFileSync(file, `${CLEAN}\n`);
    await pause(20);
    stop();
    atomicWriteFileSync(file, CLEAN);
    await pause(SETTLED_MS);
    expect(runs).toBe(0);
  });
});
