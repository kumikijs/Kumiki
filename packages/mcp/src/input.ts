import { resolve } from "node:path";
import { requireSourceFile } from "@kumikijs/cli";
import type { RegisteredCapabilities } from "@kumikijs/compiler";
import { readProgram, resolveCapabilityManifest } from "@kumikijs/compiler/node";
import { z } from "zod";

export const PROGRAM_PATH =
  "Path (relative to cwd) to a .kumiki file, or to a program in several files: a directory whose name ends in .kumiki";

export const programPath: z.ZodString = z.string().describe(PROGRAM_PATH);

/** Who makes the edit, for the tools that write. */
export const editAuthor: z.ZodOptional<z.ZodString> = z
  .string()
  .min(1)
  .optional()
  .describe(
    "The agent that makes the edit, as the edit log records it and as a lock names it. Without it, the environment variable KUMIKI_AUTHOR of the server, or `agent:local`.",
  );

/** The `author` a call gave, as the verbs take it. */
export const byAuthor = ({ author }: { author?: string | undefined }): { author?: string } =>
  author === undefined ? {} : { author };

export function absPath(path: string): string {
  return resolve(process.cwd(), path);
}

export function readSource(input: {
  source?: string | undefined;
  path?: string | undefined;
}): string {
  if (typeof input.source === "string") return input.source;
  if (input.path) return readProgram(requireSourceFile(input.path));
  throw new Error("provide either `source` or `path`");
}

export function capsForInput(input: {
  path?: string | undefined;
  capabilities?: string[] | undefined;
}): RegisteredCapabilities {
  if (input.capabilities !== undefined) return input.capabilities;
  return input.path ? resolveCapabilityManifest(absPath(input.path)) : [];
}

type CapabilityList = z.ZodOptional<z.ZodArray<z.ZodString>>;

const capabilityList = z.array(z.string()).optional();

const DEFAULT =
  "Left out, it is what the nearest kumiki.caps.json at or above `path` registers, and nothing with `source`.";

/** For the tools that typecheck `app.caps` against the list. */
export const sourceCapabilities: CapabilityList = capabilityList.describe(
  `Project-registered capabilities accepted in app.caps. ${DEFAULT}`,
);

/** For the tools that run the app with the list's providers. */
export const runCapabilities: CapabilityList = capabilityList.describe(
  `Project-registered capabilities. ${DEFAULT}`,
);

export const pathCapabilities: CapabilityList = capabilityList.describe(
  "Project-registered capabilities. Left out, it is what the nearest kumiki.caps.json at or above the path registers.",
);
