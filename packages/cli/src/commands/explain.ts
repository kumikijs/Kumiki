import type { Command } from "commander";
import { explain, missingCatalog, unexplained } from "../skills.ts";

const USAGE = "Usage: kumiki explain <code>";

export function registerExplain(program: Command): string {
  program
    .command("explain")
    .description("Print a diagnostic's entry in the error catalog: the rule, why, and the fix")
    .argument("<code>", "a diagnostic code such as E0201 or W0212")
    .allowExcessArguments(false)
    .action((code: string) => {
      const missing = missingCatalog();
      if (missing !== null) {
        console.error(`kumiki explain: ${missing}`);
        process.exit(1);
      }
      const text = explain(code);
      if (text === null) {
        console.error(`kumiki explain: ${unexplained(code)}`);
        process.exit(2);
      }
      process.stdout.write(text);
    });
  return USAGE;
}
