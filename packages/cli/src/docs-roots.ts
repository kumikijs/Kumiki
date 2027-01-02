import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The directories of the docs the CLI answers from. */
export type DocRoots = { skills: string; spec: string };

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Where the skills and the spec are read from. The build copies both beside the bundled CLI, so an
 * installed `kumiki` answers from the spec of its own version; run from source, they are the
 * repository's. `KUMIKI_SPEC_DIR` points at another spec; an empty one, which an MCP
 * client's `"env": {"KUMIKI_SPEC_DIR": ""}` or an unset CI variable expands to, counts as unset.
 */
export function docRoots(): DocRoots {
  const bundled = join(here, "spec");
  const spec =
    process.env.KUMIKI_SPEC_DIR ||
    (existsSync(bundled) ? bundled : join(here, "..", "..", "..", "docs", "spec"));
  return { skills: join(here, "skills"), spec };
}
