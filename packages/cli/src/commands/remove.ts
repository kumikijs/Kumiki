import type { Command } from "commander";
import { CASCADE_HELP, describeEdit, removeDefs } from "../mutate.ts";
import { WARN_SKIPPED } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage, printOrExit } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki remove <file> <qname>... [--cascade]";

export function registerRemove(program: Command): string {
  program
    .command("remove")
    .description("Remove one or more definitions as one op")
    .argument("[file]", PROGRAM_ARG)
    .argument(
      "[qname...]",
      "qualified names; references between the named definitions do not refuse the op",
    )
    .option("--cascade", CASCADE_HELP)
    .allowExcessArguments(false)
    .action((file: string | undefined, qnames: string[], options: { cascade?: boolean }) => {
      if (!file || qnames.length === 0 || qnames.includes("")) exitWithUsage(USAGE);
      const path = sourceFileArg(file);
      printOrExit(() =>
        describeEdit(removeDefs(path, qnames, Boolean(options.cascade), WARN_SKIPPED)),
      );
    });
  return USAGE;
}
