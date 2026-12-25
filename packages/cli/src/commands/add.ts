import { Argument, type Command } from "commander";
import { addDef, describeEdit } from "../mutate.ts";
import { LAYERS } from "../store.ts";
import { bodyFileOption, resolveBody } from "./_shared/body-input.ts";
import { WARN_SKIPPED } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage, printOrExit } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki add <file> <layer> <name> <body> [--file <path>]";

export function registerAdd(program: Command): string {
  program
    .command("add")
    .description("Add a new definition to a program")
    .argument("[file]", PROGRAM_ARG)
    .addArgument(new Argument("[layer]", "kind of definition to add").choices([...LAYERS]))
    .argument("[name]", "definition name")
    .argument(
      "[body...]",
      "body tokens: a tile's clauses or a type's parameters, if any, go first (joined by spaces; prefer --body-file for multi-line)",
    )
    .addOption(bodyFileOption(USAGE))
    .option(
      "--file <path>",
      "the file the definition goes to, from the program's directory; needed for a program in several files, and created when it has none there",
    )
    .allowExcessArguments(false)
    .action(
      async (
        file: string | undefined,
        layer: string | undefined,
        name: string | undefined,
        rest: string[],
        options: { bodyFile?: string; file?: string },
      ) => {
        if (!file || !layer || !name) exitWithUsage(USAGE);
        const body = resolveBody({ positional: rest, bodyFile: options.bodyFile, usage: USAGE });
        const path = sourceFileArg(file);
        printOrExit(() => {
          const opId = addDef(path, layer, name, body, {
            ...WARN_SKIPPED,
            ...(options.file === undefined ? {} : { file: options.file }),
          });
          return describeEdit({ op: "add", qname: `${layer}.${name}`, opId });
        });
      },
    );
  return USAGE;
}
