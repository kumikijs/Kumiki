import type { Command } from "commander";
import { smokeCmd } from "../smoke.ts";
import { capsFor } from "./_shared/caps.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki smoke <file> [--diagnostics-as-issues]";

export function registerSmoke(program: Command): string {
  program
    .command("smoke")
    .description("Mount + interact in happy-dom to catch 'compiles but doesn't render'")
    .argument("<file>", PROGRAM_ARG)
    .option(
      "--diagnostics-as-issues",
      "fail the run on any reconcile diagnostic (rebuilds that lose element identity, props that can never compare equal)",
    )
    .allowExcessArguments(false)
    .action(async (input: string, opts: { diagnosticsAsIssues?: boolean }) => {
      if (!input) exitWithUsage(USAGE);
      const inputPath = sourceFileArg(input);
      await smokeCmd(inputPath, capsFor(inputPath), {
        diagnosticsAsIssues: opts.diagnosticsAsIssues ?? false,
      });
    });
  return USAGE;
}
