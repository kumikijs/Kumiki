import type { Command } from "commander";
import { fixCmd, fixFromTest } from "../fix.ts";
import { capsFor } from "./_shared/caps.ts";
import { authorOption } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE =
  "Usage: kumiki fix <file> [--apply] [<code>] [--author <agent-id>]\n       kumiki fix <file> --auto-patch <test-name> [--apply] [--author <agent-id>]";

export function registerFix(program: Command): string {
  program
    .command("fix")
    .description("Suggest / apply auto-patches for a diagnostic or a failing test")
    .argument("<file>", PROGRAM_ARG)
    .argument("[code]", "narrow the fix to a single diagnostic code (e.g. E0301)")
    .option("--apply", "write the proposed patch to disk (default is dry-run)")
    .option("--auto-patch <test-name>", "propose a fix that makes <test-name> pass")
    .addOption(authorOption(USAGE))
    .allowExcessArguments(false)
    .action(
      async (
        file: string,
        code: string | undefined,
        options: { apply?: boolean; autoPatch?: string; author?: string },
      ) => {
        if (!file) exitWithUsage(USAGE);
        const apply = Boolean(options.apply);
        const fixPath = sourceFileArg(file);
        if (options.autoPatch !== undefined) {
          const outcome = await fixFromTest(
            fixPath,
            options.autoPatch,
            apply,
            capsFor(fixPath),
            options.author,
          );
          const repaired = outcome.status === "already-pass" || (apply && outcome.ok);
          if (!repaired) process.exitCode = 1;
          return;
        }
        process.exitCode = fixCmd(fixPath, apply, code, capsFor(fixPath), options.author);
      },
    );
  return USAGE;
}
