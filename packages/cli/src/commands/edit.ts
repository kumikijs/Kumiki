import type { Command } from "commander";
import { describeEdit, editDef } from "../mutate.ts";
import { readInputFile } from "./_shared/body-input.ts";
import { WARN_SKIPPED } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage, parseJsonOrExit, printOrExit, requireValue } from "./_shared/usage.ts";

const USAGE =
  "Usage: kumiki edit <file> <qname> <patch-json>\n       kumiki edit <file> <qname> --patch-file <path>";

async function loadPatch(
  positional: string | undefined,
  patchFile: string | undefined,
): Promise<unknown> {
  if (patchFile !== undefined && positional !== undefined) {
    console.error("--patch-file and positional <patch-json> are mutually exclusive");
    exitWithUsage(USAGE);
  }
  if (patchFile !== undefined) {
    const patch = await readInputFile(patchFile, "--patch-file");
    return parseJsonOrExit(patch, `--patch-file '${patchFile}'`);
  }
  if (positional === undefined) exitWithUsage(USAGE);
  return parseJsonOrExit(positional, "<patch-json>");
}

export function registerEdit(program: Command): string {
  program
    .command("edit")
    .description("Apply a structured patch to a definition")
    .argument("<file>", PROGRAM_ARG)
    .argument("<qname>", "qualified name")
    .argument("[patch-json]", "inline JSON patch (prefer --patch-file for large patches)")
    .option(
      "--patch-file <path>",
      "read patch JSON from a file (use '-' for stdin)",
      requireValue(USAGE),
    )
    .allowExcessArguments(false)
    .action(
      async (
        file: string,
        qname: string,
        patchJson: string | undefined,
        options: { patchFile?: string },
      ) => {
        if (!file || !qname) exitWithUsage(USAGE);
        const patch = await loadPatch(patchJson, options.patchFile);
        const path = sourceFileArg(file);
        printOrExit(() => describeEdit(editDef(path, qname, patch, WARN_SKIPPED)));
      },
    );
  return USAGE;
}
