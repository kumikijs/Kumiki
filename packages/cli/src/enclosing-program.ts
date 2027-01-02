import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parseSource } from "@kumikijs/compiler";
import { programFilePaths, programsAround } from "@kumikijs/compiler/node";

/**
 * Refuses `path`, absolute, when it is one file of a program directory: alone it is no program, as
 * its definitions name those of the other files. The only file of one is the same program as the
 * directory, so it is taken, unless the program is `changed`: the edit log and the locks are the
 * directory's.
 */
export function refuseOneFile(path: string, { changed = false }: { changed?: boolean } = {}): void {
  const program = programsAround(path)
    .filter((dir) => isPartOf(dir, path, changed))
    .at(-1);
  if (program === undefined) return;
  throw new Error(
    `"${path}" is one file of the program "${program}": name that directory in its place`,
  );
}

/** A program of its own, in a directory that only has such a name, is no part of it. */
function isPartOf(dir: string, path: string, changed: boolean): boolean {
  if (existsSync(join(dir, "package.json"))) return false;
  const entry = statSync(path, { throwIfNoEntry: false });
  // Such as a FIFO, whose text a look for an `app` would use up.
  if (entry !== undefined && !entry.isFile() && !entry.isDirectory()) return false;
  const own = relative(dir, path).split(sep).join("/");
  const isOwn = (file: string): boolean => file === own || file.startsWith(`${own}/`);
  const files = programFilePaths(dir);
  const others = files.filter((file) => !isOwn(file));
  const hasApp = (file: string): boolean => holdsApp(readFileSync(join(dir, file), "utf8"));
  return !(
    files.some((f) => isOwn(f) && hasApp(f)) &&
    (others.length === 0 ? !changed : others.some(hasApp))
  );
}

function holdsApp(source: string): boolean {
  const { defs, unread } = parseSource(source).program;
  return (
    defs.some((d) => d.kind === "AppDef") || unread?.defs.some((d) => d.layer === "app") === true
  );
}
