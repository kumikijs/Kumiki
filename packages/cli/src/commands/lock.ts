import type { Command } from "commander";
import { lockDef, lockPatternProblem } from "../mutate.ts";
import { WHO_EDITS } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage, printOrExit } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki lock <file> <agent-id> <pattern>";

export function registerLock(program: Command): string {
  program
    .command("lock")
    .description(
      `Reserve definitions for an agent: an edit of them by any other is refused. ${WHO_EDITS}`,
    )
    .argument("<file>", PROGRAM_ARG)
    .argument("<agent-id>", "the agent the lock is for, as its edits name it")
    .argument(
      "<pattern>",
      "qualified names, comma-separated, where * stands for any letters: slot.todo*,reducer.add",
    )
    .allowExcessArguments(false)
    .action((file: string, agentId: string, pattern: string) => {
      if (!file || !agentId || !pattern) exitWithUsage(USAGE);
      const problem = lockPatternProblem(pattern);
      if (problem !== undefined) {
        console.error(problem);
        exitWithUsage(USAGE);
      }
      const path = sourceFileArg(file);
      printOrExit(() => {
        lockDef(path, agentId, pattern);
        return `locked ${pattern} for ${agentId}`;
      });
    });
  return USAGE;
}
