import type { Pos } from "./ast.ts";

/** One `.kumiki` file of a program: its path from the program's directory, with `/` between names. */
export type SourceFile = { path: string; text: string };

/**
 * Opens a file in the text of a program of several, on a line of its own that the file's path ends.
 * Every other line of that text is one file's, so the program is edited and read as one text.
 */
export const FILE_MARK = "\u001C";

const byPath = (a: SourceFile, b: SourceFile): number => (a.path < b.path ? -1 : 1);

/**
 * The text of the program `files` make up, which `lex`, `compile` and the rest take as they take
 * one file's. The files go in the order of their paths, whichever order they are given in. Of no
 * files, it is a mark that names none, so it is still told from the text of an empty file.
 */
export function joinFiles(files: readonly SourceFile[]): string {
  if (files.length === 0) return `${FILE_MARK}\n`;
  return [...files]
    .sort(byPath)
    .map(({ path, text }) => {
      if (path.includes("\n")) {
        throw new Error(
          `${JSON.stringify(path)} has a line break, which the name of a program's file may not`,
        );
      }
      if (text.includes(FILE_MARK)) {
        throw new Error(
          `${path} holds the control character U+001C, which a file of a program in several files may not; in a string, write \\u{1c}`,
        );
      }
      return `${FILE_MARK}${path}\n${text}`;
    })
    .join("\n");
}

/** The files `joinFiles` joined into `source`; `undefined` when it is the text of one file. */
export function splitFiles(source: string): SourceFile[] | undefined {
  if (!source.startsWith(FILE_MARK)) return undefined;
  return source
    .slice(FILE_MARK.length)
    .split(`\n${FILE_MARK}`)
    .map((part) => {
      const end = part.indexOf("\n");
      return { path: part.slice(0, end), text: part.slice(end + 1) };
    })
    .filter(({ path }) => path !== "");
}

/**
 * `source` with what `rewrite` makes of the text of its file `path`, which is empty when the program
 * has no such file yet. Without a `path`, or in the text of one file, that text is all of `source`.
 */
export function rewriteFile(
  source: string,
  path: string | undefined,
  rewrite: (text: string) => string,
): string {
  const files = splitFiles(source);
  if (files === undefined || path === undefined) return rewrite(source);
  const others = files.filter((f) => f.path !== path);
  const text = files.find((f) => f.path === path)?.text ?? "";
  return joinFiles([...others, { path, text: rewrite(text) }]);
}

/** `pos` as a message says it: `3:5`, after the file when the program has several. */
export function placeOf(pos: Pos): string {
  return pos.file === undefined
    ? `${pos.line}:${pos.col}`
    : `${pos.file.path}:${pos.file.line}:${pos.col}`;
}
