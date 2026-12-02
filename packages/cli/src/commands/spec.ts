import type { Command } from "commander";
import { missingSpec, readSpec, specListing, unknownSpecDoc } from "../skills.ts";

const USAGE = "Usage: kumiki spec [doc]";

export function registerSpec(program: Command): string {
  program
    .command("spec")
    .description("List the spec documents, or print one")
    .argument("[doc]", "a spec document such as language, with or without .md")
    .allowExcessArguments(false)
    .action((doc: string | undefined) => {
      const missing = missingSpec();
      if (missing !== null) {
        console.error(`kumiki spec: ${missing}`);
        process.exit(1);
      }
      if (doc === undefined) {
        process.stdout.write(specListing());
        return;
      }
      const text = readSpec(doc);
      if (text === null) {
        console.error(`kumiki spec: ${unknownSpecDoc(doc)}`);
        process.exit(2);
      }
      process.stdout.write(text);
    });
  return USAGE;
}
