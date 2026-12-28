import { readFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import { Option } from "commander";
import { messageOf } from "../../text.ts";
import { exitWithUsage, requireValue } from "./usage.ts";

export function bodyFileOption(usage: string): Option {
  return new Option(
    "--body-file <path>",
    "read body from a file (use '-' for stdin); preserves whitespace",
  ).argParser(requireValue(usage));
}

type ResolveBodyArgs = {
  positional: string[];
  bodyFile: string | undefined;
  usage: string;
};

export async function resolveBody({
  positional,
  bodyFile,
  usage,
}: ResolveBodyArgs): Promise<string> {
  const hasPositional = positional.length > 0;
  if (bodyFile !== undefined && hasPositional) {
    console.error("--body-file and positional body are mutually exclusive");
    exitWithUsage(usage);
  }
  if (bodyFile !== undefined) return readInputFile(bodyFile, "--body-file");
  if (!hasPositional) exitWithUsage(usage);
  return positional.join(" ");
}

/** Reads `source` as the value of `flag`: a path, or `-` for piped stdin, to its end. */
export async function readInputFile(source: string, flag: string): Promise<string> {
  if (source === "-" && process.stdin.isTTY) {
    console.error(`${flag} '-' expects piped stdin (pipe data in, or use ${flag} <path>)`);
    process.exit(2);
  }
  try {
    // As a stream: a synchronous read of a pipe its writer has not filled yet can fail at once.
    return source === "-" ? await text(process.stdin) : readFileSync(source, "utf8");
  } catch (e) {
    console.error(`${flag} '${source}': cannot read (${messageOf(e)})`);
    process.exit(2);
  }
}
