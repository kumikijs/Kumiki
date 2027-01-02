import { lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, posix, sep } from "node:path";
import { splitFiles } from "@kumikijs/compiler";
import { isProgramFilePath } from "@kumikijs/compiler/node";
import { messageOf } from "./text.ts";
import { atomicWriteFileSync } from "./write-lock.ts";

/** `file` spelled as a program directory's paths are; an error when none of its files can be there. */
export function programFile(file: string): string {
  const path = posix.normalize(file.split(sep).join("/"));
  if (isAbsolute(file) || !isProgramFilePath(path)) {
    throw new Error(
      `"${file}" is no file of the program: it is the path of a .kumiki file, from the program's directory, and no name in it starts with "."`,
    );
  }
  return path;
}

/**
 * Runs `write`, which adds to the program at `path`, on an empty one where there is none: a file, or
 * a directory when what is added goes to a file of it. It is taken away again when `write` fails.
 */
export function beginning<T>(
  path: string,
  { inDirectory }: { inDirectory: boolean },
  write: (began: { began?: string }) => T,
): T {
  try {
    if (inDirectory) mkdirSync(path);
    else writeFileSync(path, "", { flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return write({});
    throw e;
  }
  try {
    return write({ began: path });
  } catch (e) {
    if (isEmpty(path)) rmSync(path, { recursive: true, force: true });
    throw e;
  }
}

/** Whether nothing is in the file or the directory at `path`: another writer may have put it there. */
function isEmpty(path: string): boolean {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry?.isDirectory()) {
    return readdirSync(path, { recursive: true, withFileTypes: true }).every((e) =>
      e.isDirectory(),
    );
  }
  return entry?.size === 0;
}

const textsOf = (source: string): Map<string, string> =>
  new Map((splitFiles(source) ?? []).map((f) => [f.path, f.text]));

/**
 * Writes the program at `path` as `next`, given the text `before` it has now: one file whole, or
 * each file of a directory that the two have otherwise. When one of those cannot be written, the
 * ones already written are put back.
 */
export function writeProgram(path: string, before: string, next: string): void {
  if (splitFiles(next) === undefined) {
    atomicWriteFileSync(path, next);
    return;
  }
  const had = textsOf(before);
  const has = textsOf(next);
  const written: string[] = [];
  try {
    for (const file of new Set([...had.keys(), ...has.keys()])) {
      const text = has.get(file);
      if (text === had.get(file)) continue;
      const at = join(path, file);
      // The disk may take two spellings for one file, or have a directory or a broken link there.
      if (!had.has(file) && lstatSync(at, { throwIfNoEntry: false }) !== undefined) {
        throw new Error(`${at} is there already, and not as a file of the program`);
      }
      putFile(at, text);
      written.push(file);
    }
  } catch (e) {
    try {
      for (const file of written) putFile(join(path, file), had.get(file));
    } catch (r) {
      throw new Error(
        `${messageOf(e)}; putting the files written before it back failed too (${messageOf(r)}), so ${path} holds part of the edit`,
        { cause: e },
      );
    }
    throw e;
  }
}

function putFile(at: string, text: string | undefined): void {
  if (text === undefined) {
    rmSync(at);
    return;
  }
  mkdirSync(dirname(at), { recursive: true });
  atomicWriteFileSync(at, text);
}
