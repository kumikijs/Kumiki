import type { Command } from "commander";
import { missingSpec, readSpec, searchSpec, specListing } from "../spec.ts";

const USAGE = "Usage: kumiki spec [doc] [section] [--outline] [--search <words...>]";

type SpecOptions = { outline?: boolean; search?: string[] };

function fail(code: number, why: string): never {
  console.error(`kumiki spec: ${why}`);
  process.exit(code);
}

export function registerSpec(program: Command): string {
  program
    .command("spec")
    .description("List the pages of the spec, print a page or a section of one, or search them all")
    .argument("[doc]", "a page, such as language/types")
    .argument("[section]", "a section of it, by its number, its heading or its id")
    .option("--outline", "print the headings of the page with their sizes")
    .option("--search <words...>", "print the sections that contain all of the words")
    .allowExcessArguments(false)
    .action((doc: string | undefined, section: string | undefined, options: SpecOptions) => {
      const missing = missingSpec();
      if (missing !== null) fail(1, missing);
      const { outline = false, search } = options;
      if (search) {
        if (doc !== undefined || outline) fail(2, "--search takes neither a page nor --outline");
        process.stdout.write(searchSpec(search.join(" ")));
        return;
      }
      if (doc === undefined) {
        if (outline) fail(2, "--outline takes a page, such as language/types");
        process.stdout.write(specListing());
        return;
      }
      if (outline && section !== undefined) fail(2, "--outline takes a page, not a section");
      const answer = readSpec(doc, { section, outline });
      if ("unknown" in answer) fail(2, answer.unknown);
      process.stdout.write(answer.text);
    });
  return USAGE;
}
