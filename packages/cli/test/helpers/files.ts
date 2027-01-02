import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { load, renameDef, type Store } from "@kumikijs/cli";
import { programFilePaths } from "@kumikijs/compiler/node";
import { onTestFinished } from "vitest";

/** The `app` clause block of a fixture whose root tile is `App`. */
export const APP_A = `app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** A way a path can hold no program: its last name, how to make it, and how a verb refuses it. */
type NoProgram = {
  name: string;
  make: (path: string) => void;
  refusal: (path: string) => string;
  /** Whether an `add` begins a program there. */
  free?: true;
};

export const NO_PROGRAM: Array<[string, NoProgram]> = [
  [
    "does not exist",
    {
      name: "other.kumiki",
      make: () => undefined,
      free: true,
      refusal: (path) => `File "${path}" not found`,
    },
  ],
  [
    "is a directory whose name does not end in .kumiki",
    {
      name: "other",
      make: (path) => mkdirSync(path),
      refusal: (path) =>
        `"${path}" is a directory, and only one whose name ends in ".kumiki" is a program`,
    },
  ],
];

/**
 * A fresh directory under `parent` (the OS temp dir by default), removed when the current test
 * finishes.
 */
export function tempDir(parent: string = tmpdir()): string {
  const dir = mkdtempSync(join(parent, "kumiki-cli-test-"));
  // Retried: on Windows a server or watcher that closed a moment before can still hold the files.
  onTestFinished(() =>
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }),
  );
  return dir;
}

/** Write `source` to `name` in a fresh temp directory; return the file's path. */
export function seed(source: string, name = "app.kumiki"): string {
  const file = join(tempDir(), name);
  writeFileSync(file, source);
  return file;
}

/** Write `lines`, newline-terminated, to `name` in a fresh temp directory; return its path. */
export function seedLines(lines: readonly string[], name = "in.kumiki"): string {
  return seed(`${lines.join("\n")}\n`, name);
}

/** Write a program of several files, each `files` names by its path, to `name` in a fresh temp directory. */
export function seedFiles(files: Record<string, string>, name = "app.kumiki"): string {
  const dir = join(tempDir(), name);
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), source);
  }
  return dir;
}

/** The text of each file of the program directory `dir`, by its path from there. */
export function readFiles(dir: string): Record<string, string> {
  return Object.fromEntries(
    programFilePaths(dir)
      .sort()
      .map((path) => [path, read(join(dir, path))]),
  );
}

/** Copy `src` into a fresh temp directory, so a write verb can change the copy. */
export function seedCopy(src: string, name = "input.kumiki"): string {
  const file = join(tempDir(), name);
  copyFileSync(src, file);
  return file;
}

/** The text of `file`, as a write verb left it. */
export const read = (file: string): string => readFileSync(file, "utf8");

/** Rename `qname` to `to` in `file`; return the file's text afterwards. */
export function renamed(file: string, qname: string, to: string): string {
  renameDef(file, qname, to);
  return read(file);
}

/** Load `source` as the store of a file holding it. */
export function storeOf(source: string): Store {
  return load(seed(source));
}
