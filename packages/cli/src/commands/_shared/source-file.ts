import { requireSourceFile } from "../../store.ts";
import { messageOf } from "../../text.ts";

/** What the argument that names a program is, in every verb's help. */
export const PROGRAM_ARG = "a .kumiki file, or a program's directory, whose name ends in .kumiki";

export function sourceFileArg(arg: string): string {
  try {
    return requireSourceFile(arg);
  } catch (e) {
    console.error(messageOf(e));
    process.exit(1);
  }
}
