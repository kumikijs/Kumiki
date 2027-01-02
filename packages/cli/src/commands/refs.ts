import type { Command } from "commander";
import {
  describeSite,
  findEntry,
  findReferences,
  load,
  MAY_REFER,
  mentionsOf,
  type RefSite,
} from "../store.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki refs <file> <qname>";

export function refsCmd(inputArg: string, qname: string): void {
  const store = load(sourceFileArg(inputArg));
  if (findEntry(store, qname) === undefined) {
    console.error(`Definition "${qname}" not found`);
    process.exit(1);
  }
  const refs = findReferences(store, qname);
  const mentions = mentionsOf(store, qname);
  if (refs.length + mentions.length === 0) {
    console.log(`(no references to ${qname})`);
    return;
  }
  const program = inputArg.replace(/[\\/]+$/, "");
  const at = (site: Pick<RefSite, "file" | "line">): string =>
    `${program}${site.file === undefined ? ":" : "/"}${describeSite(site)}`;
  for (const r of refs) console.log(`${r.qname}  ${at(r)}`);
  for (const m of mentions) console.log(`${m.label}  ${at(m)}  ${MAY_REFER}`);
}

export function registerRefs(program: Command): string {
  program
    .command("refs")
    .description("Print every definition that references <qname>")
    .argument("<file>", PROGRAM_ARG)
    .argument("<qname>", "qualified name")
    .allowExcessArguments(false)
    .action((input: string, qname: string) => {
      if (!input || !qname) exitWithUsage(USAGE);
      refsCmd(input, qname);
    });
  return USAGE;
}
