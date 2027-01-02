import type { Command } from "commander";
import { formatDiagnostic } from "../diagnostic.ts";
import { viewHash, viewHistory } from "../mutate.ts";
import { findEntry, load, viewDef, viewedErrors, viewWithDeps } from "../store.ts";
import { WARN_SKIPPED } from "./_shared/op-log.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE = "Usage: kumiki view <file> <qname> [--with-deps|--hash|--history]";

type ViewMode = "text" | "with-deps" | "hash" | "history";

export function viewCmd(inputArg: string, qname: string, mode: ViewMode): void {
  const path = sourceFileArg(inputArg);
  if (mode === "history") {
    const log = viewHistory(path, qname, WARN_SKIPPED);
    if (log.length === 0) {
      console.log(`(no history for ${qname})`);
      return;
    }
    for (const e of log) {
      console.log(`${e["op-id"]}  ${new Date(e.ts).toISOString()}  ${e.op}  by ${e.author}`);
    }
    return;
  }
  const store = load(path);
  if (findEntry(store, qname) === undefined) {
    console.error(`Definition "${qname}" not found`);
    process.exit(1);
  }
  const show = { hash: viewHash, "with-deps": viewWithDeps, text: viewDef }[mode];
  console.log(show(store, qname));
  // Beside the text and not in it, which is the definition's own.
  for (const d of viewedErrors(store, qname, mode === "with-deps")) {
    console.error(formatDiagnostic(d));
  }
}

export function registerView(program: Command): string {
  program
    .command("view")
    .description("Print a definition (optionally with deps, hash, or history)")
    .argument("<file>", PROGRAM_ARG)
    .argument("<qname>", "qualified name")
    .option("--with-deps", "also print definitions it depends on")
    .option("--hash", "print the content-hash instead of the body")
    .option("--history", "print the op-log history for <qname>")
    .allowExcessArguments(false)
    .action(
      (
        input: string,
        qname: string,
        options: { withDeps?: boolean; hash?: boolean; history?: boolean },
      ) => {
        if (!input || !qname) exitWithUsage(USAGE);
        const mode: ViewMode = options.history
          ? "history"
          : options.hash
            ? "hash"
            : options.withDeps
              ? "with-deps"
              : "text";
        viewCmd(input, qname, mode);
      },
    );
  return USAGE;
}
