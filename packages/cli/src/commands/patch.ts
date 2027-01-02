import { resolve } from "node:path";
import type { Command } from "commander";
import { describeBundle, describeRevert, patchApplyFile, patchRevertAll } from "../mutate.ts";
import { authorOption, writeOptions } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg, sourceFileOrNewArg } from "./_shared/source-file.ts";
import { exitWithUsage, printOrExit } from "./_shared/usage.ts";

const APPLY_USAGE = "Usage: kumiki patch apply <file> <ops.jsonl> [--author <agent-id>]";
const REVERT_USAGE = "Usage: kumiki patch revert <file> <op-id...> [--author <agent-id>]";
const USAGE =
  "Usage: kumiki patch apply <file> <ops.jsonl> [--author <agent-id>]\n       kumiki patch revert <file> <op-id...> [--author <agent-id>]";

export function registerPatch(program: Command): string {
  const patch = program
    .command("patch")
    .description("Apply or revert batched op-log patches")
    .action(() => exitWithUsage(`${APPLY_USAGE}\n${REVERT_USAGE}`));

  patch
    .command("apply")
    .description("Replay an ops.jsonl file against <file>")
    .argument("<file>", PROGRAM_ARG)
    .argument("<ops-file>", "ops JSONL file")
    .addOption(authorOption(APPLY_USAGE))
    .allowExcessArguments(false)
    .action((file: string, opsFile: string, options: { author?: string }) => {
      if (!file || !opsFile) exitWithUsage(APPLY_USAGE);
      const path = sourceFileOrNewArg(file);
      printOrExit(() =>
        describeBundle(
          patchApplyFile(path, resolve(process.cwd(), opsFile), writeOptions(options)),
        ),
      );
    });

  patch
    .command("revert")
    .description("Revert previously-applied ops by id, several as one write")
    .argument("<file>", PROGRAM_ARG)
    .argument("<op-id...>", "the op ids to revert, in any order")
    .addOption(authorOption(REVERT_USAGE))
    .allowExcessArguments(false)
    .action((file: string, opIds: string[], options: { author?: string }) => {
      if (!file || opIds.some((id) => id === "")) exitWithUsage(REVERT_USAGE);
      const path = sourceFileArg(file);
      printOrExit(() => describeRevert(patchRevertAll(path, opIds, writeOptions(options))));
    });
  return USAGE;
}
