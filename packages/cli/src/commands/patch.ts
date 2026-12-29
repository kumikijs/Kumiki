import { resolve } from "node:path";
import type { Command } from "commander";
import { describeBundle, describeRevert, patchApplyFile, patchRevertAll } from "../mutate.ts";
import { WARN_SKIPPED } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage, printOrExit } from "./_shared/usage.ts";

const APPLY_USAGE = "Usage: kumiki patch apply <file> <ops.jsonl>";
const REVERT_USAGE = "Usage: kumiki patch revert <file> <op-id>...";
const USAGE =
  "Usage: kumiki patch apply <file> <ops.jsonl>\n       kumiki patch revert <file> <op-id>...";

export function registerPatch(program: Command): string {
  const patch = program
    .command("patch")
    .description("Apply or revert batched op-log patches")
    .action(() => exitWithUsage(`${APPLY_USAGE}\n${REVERT_USAGE}`));

  patch
    .command("apply")
    .description("Replay an ops.jsonl file against <file>")
    .argument("[file]", PROGRAM_ARG)
    .argument("[ops-file]", "ops JSONL file")
    .allowExcessArguments(false)
    .action((file: string | undefined, opsFile: string | undefined) => {
      if (!file || !opsFile) exitWithUsage(APPLY_USAGE);
      const path = sourceFileArg(file);
      printOrExit(() =>
        describeBundle(patchApplyFile(path, resolve(process.cwd(), opsFile), WARN_SKIPPED)),
      );
    });

  patch
    .command("revert")
    .description("Revert previously-applied ops by id, several as one write")
    .argument("[file]", PROGRAM_ARG)
    .argument("[op-ids...]", "the op ids to revert, in any order")
    .allowExcessArguments(false)
    .action((file: string | undefined, opIds: string[]) => {
      if (!file || opIds.length === 0) exitWithUsage(REVERT_USAGE);
      const path = sourceFileArg(file);
      printOrExit(() => describeRevert(patchRevertAll(path, opIds, WARN_SKIPPED)));
    });
  return USAGE;
}
