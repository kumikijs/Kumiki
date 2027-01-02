import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The version of the package that the module at `moduleUrl` is of. The manifest is one directory up
 * from `src/` as from the built `dist/`, so the version is never a copy that a release has to update.
 */
export function packageVersion(moduleUrl: string): string {
  const manifest = join(dirname(fileURLToPath(moduleUrl)), "..", "package.json");
  return (JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version;
}

export const cliVersion = (): string => packageVersion(import.meta.url);
