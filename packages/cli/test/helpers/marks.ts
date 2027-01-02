const MARK = /«([^|»]*)\|([^»]*)»/g;

/**
 * A program in which `«from|to»` marks what a repair writes: the program as it is written, as it is
 * repaired, and the position of the first mark.
 */
export function readMarks(marked: string): {
  source: string;
  repaired: string;
  pos: { line: number; col: number };
} {
  const first = marked.slice(0, marked.search(MARK));
  return {
    source: marked.replace(MARK, "$1"),
    repaired: marked.replace(MARK, "$2"),
    pos: { line: first.split("\n").length, col: first.length - first.lastIndexOf("\n") },
  };
}
