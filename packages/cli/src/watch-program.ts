import { type FSWatcher, realpathSync, watch } from "node:fs";
import { basename, dirname } from "node:path";
import { isProgramDirectory } from "@kumikijs/compiler/node";

/** Long enough for the several events of one save, which may remove the file for a moment. */
const QUIET_MS = 100;

/**
 * Call `onChange` once for each save of the program at `path`. Returns what ends the watch.
 *
 * A file is watched through its directory: a save that renames another file over it would leave a
 * watch of the file itself on the one that was replaced.
 */
export function watchProgram(path: string, onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = (): void => {
    clearTimeout(timer);
    timer = setTimeout(onChange, QUIET_MS);
  };
  const watchers: FSWatcher[] = isProgramDirectory(path)
    ? [watch(path, { recursive: true }, changed)]
    : Array.from(entriesOf(path), ([directory, names]) =>
        watch(directory, (_event, name) => {
          // A platform that cannot say which entry changed says nothing, not that none did.
          if (name === null || names.has(name)) changed();
        }),
      );
  return () => {
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}

/** Each directory a save of the file at `path` can happen in, and the names it has there. */
function entriesOf(path: string): Map<string, Set<string>> {
  // The file's own path differs where `path` is a link, or is written in another letter case.
  const own = realpathSync.native(path);
  const entries = new Map<string, Set<string>>();
  for (const [directory, name] of [
    [realpathSync.native(dirname(path)), basename(path)],
    [dirname(own), basename(own)],
  ] as const) {
    entries.set(directory, (entries.get(directory) ?? new Set()).add(name));
  }
  return entries;
}
