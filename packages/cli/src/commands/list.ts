import { Argument, type Command } from "commander";
import { describeFault, describeLines, LAYERS, listDefs, load } from "../store.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki list <file> [layer]";

export function listCmd(inputArg: string, layer?: string): void {
  const store = load(sourceFileArg(inputArg));
  const entries = listDefs(store, layer);
  for (const e of entries) {
    const { layer = "?", name = "?", error } = e;
    const fault = error === undefined ? "" : `  ${describeFault(error)}`;
    console.log(`${layer.padEnd(8)} ${name}  (${describeLines(e)})${fault}`);
  }
}

export function registerList(program: Command): string {
  program
    .command("list")
    .description("List every definition in a program (optionally filtered by layer)")
    .argument("<file>", PROGRAM_ARG)
    .addArgument(new Argument("[layer]", "definition label to filter by").choices([...LAYERS]))
    .allowExcessArguments(false)
    .action((input: string, layer: string | undefined) => {
      if (!input) exitWithUsage(USAGE);
      listCmd(input, layer);
    });
  return USAGE;
}
