import type { Command } from "commander";
import { describeEdit, renameDef } from "../mutate.ts";
import { authorOption, writeOptions } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage, printOrExit } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki rename <file> <qname> <new-name> [--author <agent-id>]";

export function registerRename(program: Command): string {
  program
    .command("rename")
    .description("Rename a definition")
    .argument("<file>", PROGRAM_ARG)
    .argument("<qname>", "qualified name")
    .argument("<new-name>", "new bare name")
    .addOption(authorOption(USAGE))
    .allowExcessArguments(false)
    .action((file: string, qname: string, newName: string, options: { author?: string }) => {
      if (!file || !qname || !newName) exitWithUsage(USAGE);
      const path = sourceFileArg(file);
      printOrExit(() => describeEdit(renameDef(path, qname, newName, writeOptions(options))));
    });
  return USAGE;
}
