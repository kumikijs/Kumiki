import { requireSourceFile, requireSourceFileOrNew } from "../../store.ts";
import { messageOf } from "../../text.ts";

/** What the argument that names a program is, in every verb's help. */
export const PROGRAM_ARG = "a .kumiki file, or a program's directory, whose name ends in .kumiki";

export const sourceFileArg = (arg: string): string => orExit(() => requireSourceFile(arg));

/** For a verb that begins the program where there is none at the path yet. */
export const sourceFileOrNewArg = (arg: string): string =>
  orExit(() => requireSourceFileOrNew(arg));

function orExit(path: () => string): string {
  try {
    return path();
  } catch (e) {
    console.error(messageOf(e));
    process.exit(1);
  }
}
