import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { CHILD_TIMEOUT_MS } from "./cli.ts";

const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
);

/** What `tsc` prints of `file` and the declarations it imports, checked strictly: "" for no error. */
export function tscOutput(file: string): string {
  const flags = "--ignoreConfig --noEmit --strict --target ES2022 --lib ES2022,DOM --module ESNext";
  const run = spawnSync(
    process.execPath,
    [TSC, ...flags.split(" "), "--moduleResolution", "Bundler", "--pretty", "false", file],
    { encoding: "utf8", timeout: CHILD_TIMEOUT_MS },
  );
  if (run.error !== undefined) throw run.error;
  return `${run.stdout}${run.stderr}`;
}
