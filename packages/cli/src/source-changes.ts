import { splitFiles } from "@kumikijs/compiler";
import { type Entry, labelOf, linesInFile, loadSource, type Store } from "./store.ts";

/** Lines of a program that an edit wrote in place of others. */
export type SourceChange = {
  /** The file they are in, when the program has several. */
  file?: string;
  /** The number of the first one, from 1, in the text before the edit. */
  line: number;
  /** The definitions they are in, by qualified name. */
  definitions: string[];
  before: string[];
  after: string[];
};

/** A run of lines that differ: `removed` of the old ones from `from`, for `added` new ones from `to`. */
type Hunk = { from: number; removed: number; to: number; added: number };

/** What an edit from `before` to `after`, a source of the same program, changed, in order. */
export function sourceChanges(before: Store, after: string): SourceChange[] {
  if (before.source === after) return [];
  const old = filesOf(before.source);
  const now = filesOf(after);
  let written: Store | undefined;
  const definitionsOf = (file: string | undefined, { from, removed, to, added }: Hunk) => {
    const had = definitionsOn(before.entries, file, from, removed);
    // Most edits leave as many lines, in the definition they were in, and need no second parse.
    if (had.length > 0 && added <= removed) return had;
    written ??= loadSource(after);
    return [...new Set([...had, ...definitionsOn(written.entries, file, to, added)])];
  };
  return [...new Set([...old.keys(), ...now.keys()])].flatMap((file) => {
    const a = linesOf(old.get(file));
    const b = linesOf(now.get(file));
    return hunksOf(a, b).map((hunk) => ({
      ...(file === undefined ? {} : { file }),
      line: hunk.from + 1,
      definitions: definitionsOf(file, hunk),
      before: a.slice(hunk.from, hunk.from + hunk.removed),
      after: b.slice(hunk.to, hunk.to + hunk.added),
    }));
  });
}

/** The definitions the changes are in, each once. */
export const definitionsChanged = (changes: readonly SourceChange[]): string[] => [
  ...new Set(changes.flatMap((c) => c.definitions)),
];

const filesOf = (source: string): Map<string | undefined, string> => {
  const files = splitFiles(source);
  return files === undefined
    ? new Map([[undefined, source]])
    : new Map(files.map(({ path, text }) => [path, text]));
};

const linesOf = (text: string | undefined): string[] => (text ? text.split(/\r?\n/) : []);

function definitionsOn(
  entries: readonly Entry[],
  file: string | undefined,
  from: number,
  count: number,
): string[] {
  return entries
    .filter((e) => {
      const at = linesInFile(e);
      return at.file === file && at.startLine <= from + count && at.endLine > from;
    })
    .map(labelOf);
}

/** The runs of lines a shortest edit from `a` to `b` changes, as Myers' algorithm finds one. */
function hunksOf(a: readonly string[], b: readonly string[]): Hunk[] {
  const most = a.length + b.length;
  const reach = new Map([[1, 0]]);
  const trace: Map<number, number>[] = [];
  for (let d = 0; d <= most; d++) {
    trace.push(new Map(reach));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && reach.get(k - 1)! < reach.get(k + 1)!);
      let x = down ? reach.get(k + 1)! : reach.get(k - 1)! + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      reach.set(k, x);
      if (x >= a.length && x - k >= b.length) return backtrack(trace, a.length, b.length);
    }
  }
  return [];
}

function backtrack(trace: readonly Map<number, number>[], endX: number, endY: number): Hunk[] {
  const hunks: Hunk[] = [];
  let x = endX;
  let y = endY;
  for (let d = trace.length - 1; d > 0; d--) {
    const reach = trace[d]!;
    const k = x - y;
    const down = k === -d || (k !== d && reach.get(k - 1)! < reach.get(k + 1)!);
    const from = reach.get(down ? k + 1 : k - 1)!;
    const to = from - (down ? k + 1 : k - 1);
    const last = hunks.at(-1);
    const [removed, added] = down ? [0, 1] : [1, 0];
    // Adjacent to the run after it, which the walk, from the end, came to first.
    if (last !== undefined && last.from === from + removed && last.to === to + added) {
      hunks[hunks.length - 1] = {
        from,
        removed: last.removed + removed,
        to,
        added: last.added + added,
      };
    } else hunks.push({ from, removed, to, added });
    x = from;
    y = to;
  }
  return hunks.reverse();
}
