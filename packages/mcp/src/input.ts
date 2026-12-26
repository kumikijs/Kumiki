import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { requireSourceFile } from "@kumikijs/cli";
import type { RegisteredCapabilities } from "@kumikijs/compiler";
import { resolveCapabilityManifest } from "@kumikijs/compiler/node";
import { z } from "zod";

export function absPath(path: string): string {
  return resolve(process.cwd(), path);
}

export function readSource(input: {
  source?: string | undefined;
  path?: string | undefined;
}): string {
  if (typeof input.source === "string") return input.source;
  if (input.path) return readFileSync(requireSourceFile(input.path), "utf8");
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
