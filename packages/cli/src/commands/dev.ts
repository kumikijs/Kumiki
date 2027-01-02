import { resolve } from "node:path";
import type { Command, OptionValues } from "commander";
import type { DevCmdOptions } from "../dev.ts";
import { BASE_OPTION, parseBase } from "./_shared/base.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage, requireValue } from "./_shared/usage.ts";

const USAGE =
  "Usage: kumiki dev <file> [--port <n>] [--base <path>] [--episode-log <file>] [--strict-a11y] [--no-panel]";

function parsePort(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    console.error(`invalid --port '${raw}': expected integer 0..65535`);
    process.exit(2);
  }
  return n;
}

function parseEpisodeLog(raw: string): string {
  return resolve(process.cwd(), requireValue(USAGE)(raw));
}

type DevOptions = OptionValues & {
  port?: number;
  base?: string;
  episodeLog?: string;
  strictA11y?: boolean;
  panel: boolean;
};

export function registerDev(program: Command): string {
  program
    .command("dev")
    .description("Run a Vite-backed dev server with HMR + episode/dev panel")
    .argument("<file>", PROGRAM_ARG)
    .option("--port <n>", "TCP port to bind", parsePort)
    .option(...BASE_OPTION, parseBase)
    .option("--episode-log <path>", "append committed episodes here", parseEpisodeLog)
    .option("--strict-a11y", "promote a11y warnings to errors")
    .option("--no-panel", "leave the panel off the page; errors are still shown over it")
    .allowExcessArguments(false)
    .action(async (input: string, options: DevOptions) => {
      if (!input) exitWithUsage(USAGE);
      const inputPath = sourceFileArg(input);
      const devOpts: DevCmdOptions = {
        ...(options.port !== undefined ? { port: options.port } : {}),
        ...(options.base !== undefined ? { base: options.base } : {}),
        ...(options.episodeLog !== undefined ? { episodeLog: options.episodeLog } : {}),
        ...(options.strictA11y ? { strictA11y: true } : {}),
        panel: options.panel,
      };
      const { devCmd } = await import("../dev.ts");
      await devCmd(inputPath, devOpts);
    });
  return USAGE;
}
