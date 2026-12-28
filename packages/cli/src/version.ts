import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The version of the package this CLI is. Its manifest is one directory up from this module, from
 * `src/` as from the built `dist/`, so the version is never a copy that a release has to update.
 */
export function cliVersion(): string {
  const manifest = join(dirname(fileURLToPath(import.meta.url)), "..", "package.json");
  return (JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version;
}
