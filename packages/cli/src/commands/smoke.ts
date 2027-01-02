import type { Command } from "commander";
import { smokeCmd } from "../smoke.ts";
import { capsFor } from "./_shared/caps.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki smoke <file> [--path <path>]* [--diagnostics-as-issues]";

const collect = (path: string, before: string[]): string[] => [...before, path];

export function registerSmoke(program: Command): string {
  program
    .command("smoke")
    .description("Mount + interact in happy-dom to catch 'compiles but doesn't render'")
    .argument("<file>", PROGRAM_ARG)
    .option(
      "--diagnostics-as-issues",
      "fail the run on any reconcile diagnostic (rebuilds that lose element identity, props that can never compare equal)",
    )
    .option(
      "--path <path>",
      "also open the app at this path, as a route with a parameter needs: --path /todos/1",
      collect,
      [],
    )
    .allowExcessArguments(false)
    .action(async (input: string, opts: { diagnosticsAsIssues?: boolean; path: string[] }) => {
      if (!input) exitWithUsage(USAGE);
      const inputPath = sourceFileArg(input);
      await smokeCmd(inputPath, capsFor(inputPath), {
        diagnosticsAsIssues: opts.diagnosticsAsIssues ?? false,
        paths: opts.path,
      });
    });
  return USAGE;
}
