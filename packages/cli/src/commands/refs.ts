import type { Command } from "commander";
import { describeSite, findReferences, load } from "../store.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki refs <input.kumiki> <qname>";

export function refsCmd(inputArg: string, qname: string): void {
  const store = load(sourceFileArg(inputArg));
  if (!store.byQName.has(qname)) {
    console.error(`Definition "${qname}" not found`);
    process.exit(1);
  }
  const refs = findReferences(store, qname);
  if (refs.length === 0) {
    console.log(`(no references to ${qname})`);
    return;
  }
  const program = inputArg.replace(/[\\/]+$/, "");
  for (const r of refs) {
    const separator = r.file === undefined ? ":" : "/";
    console.log(`${r.qname}  ${program}${separator}${describeSite(r)}`);
  }
}

export function registerRefs(program: Command): string {
  program
    .command("refs")
    .description("Print every definition that references <qname>")
    .argument("[input]", PROGRAM_ARG)
    .argument("[qname]", "qualified name")
    .allowExcessArguments(false)
    .action((input: string | undefined, qname: string | undefined) => {
      if (!input || !qname) exitWithUsage(USAGE);
      refsCmd(input, qname);
    });
  return USAGE;
}
