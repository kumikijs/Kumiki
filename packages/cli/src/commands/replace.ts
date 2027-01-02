import type { Command } from "commander";
import { describeEdit, replaceDef } from "../mutate.ts";
import { bodyFileOption, resolveBody } from "./_shared/body-input.ts";
import { authorOption, writeOptions } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage, printOrExit } from "./_shared/usage.ts";

const USAGE =
  "Usage: kumiki replace <file> <qname> <body> [--author <agent-id>]\n       kumiki replace <file> <qname> --body-file <path> [--author <agent-id>]";

export function registerReplace(program: Command): string {
  program
    .command("replace")
    .description("Write an existing definition anew")
    .argument("<file>", PROGRAM_ARG)
    .argument("<qname>", "qualified name (layer.name)")
    .argument(
      "[body...]",
      "the whole definition, or what follows its name: that keeps a tile's clauses or a type's parameters it does not state, and drops them when it starts with `=` (joined by spaces; prefer --body-file for multi-line)",
    )
    .addOption(bodyFileOption(USAGE))
    .addOption(authorOption(USAGE))
    .allowExcessArguments(false)
    .action(
      async (
        file: string,
        qname: string,
        rest: string[],
        options: { bodyFile?: string; author?: string },
      ) => {
        if (!file || !qname) exitWithUsage(USAGE);
        const body = await resolveBody({
          positional: rest,
          bodyFile: options.bodyFile,
          usage: USAGE,
        });
        const path = sourceFileArg(file);
        printOrExit(() => describeEdit(replaceDef(path, qname, body, writeOptions(options))));
      },
    );
  return USAGE;
}
