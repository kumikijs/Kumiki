import { statSync } from "node:fs";
import { join } from "node:path";
import { isProgramDirectory, programFilePaths } from "@kumikijs/compiler/node";

/** Between two looks at the files. A save is over once two in a row find the same. */
const LOOK_MS = 100;

/**
 * Call `onChange` once for each save of the program at `path`. Returns what ends the watch.
 *
 * The files are looked at by their paths, as a run reads them. What a system reports by itself is
 * about the file or the directory that was there when the watch began, so it goes silent when a save
 * replaces a file, a checkout takes the directory away, or a link or a mount leads somewhere else.
 */
export function watchProgram(path: string, onChange: () => void): () => void {
  let known = stampOf(path);
  let last = known;
  const looking = setInterval(() => {
    const now = stampOf(path);
    if (now === last && now !== known) {
      known = now;
      onChange();
    }
    last = now;
  }, LOOK_MS);
  return () => clearInterval(looking);
}

/** What is the same until one of the files of the program at `path` is written, replaced, added or removed. */
function stampOf(path: string): string {
  try {
    const files = isProgramDirectory(path)
      ? programFilePaths(path).map((file) => join(path, file))
      : [path];
    return files
      .map((file) => {
        const { dev, ino, size, mtimeNs } = statSync(file, { bigint: true });
        return [file, dev, ino, size, mtimeNs].join("\t");
      })
      .join("\n");
  } catch {
    return "";
  }
}
