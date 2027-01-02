import { Option } from "commander";
import { describeSkipped, type OpLogOptions, type WriteOptions } from "../../mutate.ts";
import { exitWithUsage, requireValue } from "./usage.ts";

// Printed at once, not by `process.emitWarning`, which waits a tick: a verb that then fails exits
// before such a warning is printed.
export const WARN_SKIPPED: OpLogOptions = {
  onSkipped: (skipped) => console.warn(`warning: ${describeSkipped(skipped)}`),
};

/** How a lock knows whose an edit is, for the help of the verbs about locks. */
export const WHO_EDITS =
  "An edit is made by the agent its --author names; without one, by the agent the environment variable KUMIKI_AUTHOR names, or by agent:local.";

/** The option of a verb that writes which says who does. */
export const authorOption = (usage: string): Option =>
  new Option(
    "--author <agent-id>",
    "the agent that makes the edit, for the edit log and for `lock` (default: the variable KUMIKI_AUTHOR, or agent:local)",
  ).argParser((raw) => (raw === "" ? exitWithUsage(usage) : requireValue(usage)(raw)));

/** What a verb that writes is called with, for the options its command line gave. */
export const writeOptions = ({ author }: { author?: string }): WriteOptions => ({
  ...WARN_SKIPPED,
  ...(author === undefined ? {} : { author }),
});
