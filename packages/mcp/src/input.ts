import { resolve } from "node:path";
import { requireSourceFile } from "@kumikijs/cli";
import { readProgram, resolveCapabilities } from "@kumikijs/compiler/node";
import { z } from "zod";

export const PROGRAM_PATH =
  "Path (relative to cwd) to a .kumiki file, or to a program in several files: a directory whose name ends in .kumiki";

export const programPath: z.ZodString = z.string().describe(PROGRAM_PATH);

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
}): string[] {
  if (input.path) return resolveCapabilities(absPath(input.path));
  return input.capabilities ?? [];
}

type CapabilityList = z.ZodOptional<z.ZodArray<z.ZodString>>;

const capabilityList = z.array(z.string()).optional();

const READ_FROM_PATH =
  "With `path`, the nearest kumiki.caps.json at or above it is read automatically.";

/** For the tools that typecheck `app.caps` against the list. */
export const sourceCapabilities: CapabilityList = capabilityList.describe(
  `Project-registered capabilities accepted in app.caps (when passing \`source\`). ${READ_FROM_PATH}`,
);

/** For the tools that run the app with the list's providers. */
export const runCapabilities: CapabilityList = capabilityList.describe(
  `Project-registered capabilities (when passing \`source\`). ${READ_FROM_PATH}`,
);

export const pathCapabilities: CapabilityList = capabilityList.describe(
  "Project-registered capabilities. Defaults to the nearest kumiki.caps.json at or above the path.",
);
