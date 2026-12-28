import { resolveCapabilityManifest } from "@kumikijs/compiler/node";
import type { Command } from "commander";
import { testCmd } from "../smoke.ts";
import { capsFor } from "./_shared/caps.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki test <file> [<name>|<prefix>*] [--coverage] [--watch]";

export function registerTest(program: Command): string {
  program
    .command("test")
    .description("Run in-language reducer-test / tile-test / property-test definitions")
    .argument("<file>", PROGRAM_ARG)
    .argument("[filter]", "test name or name prefix (with trailing *)")
    .option("--coverage", "print per-reducer / effect / tile coverage")
    .option("--watch", "re-run tests on file change")
    .allowExcessArguments(false)
    .action(
      async (
        input: string,
        filter: string | undefined,
        options: { coverage?: boolean; watch?: boolean },
      ) => {
        if (!input) exitWithUsage(USAGE);
        const inputPath = sourceFileArg(input);
        const watch = Boolean(options.watch);
        // Under --watch a manifest that cannot be read fails that run, and the watch goes on.
        const capabilities = watch
          ? () => resolveCapabilityManifest(inputPath)
          : capsFor(inputPath);
        await testCmd(inputPath, filter, capabilities, {
          coverage: Boolean(options.coverage),
          watch,
        });
      },
    );
  return USAGE;
}
