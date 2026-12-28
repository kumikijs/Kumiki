import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
);

const FLAGS =
  "--ignoreConfig --noEmit --strict --target ES2022 --module ESNext --moduleResolution Bundler --skipLibCheck --pretty false";

/**
 * The first line of each error `tsc` reports of `file`, checked strictly as a module of a project:
 * a package it imports is read by its published types.
 */
export function tscErrors(file: string): string[] {
  const { error, status, stdout, stderr } = spawnSync(
    process.execPath,
    [TSC, ...FLAGS.split(" "), file],
    { encoding: "utf8" },
  );
  if (error) throw error;
  const errors = [...stdout.matchAll(/error (TS\d+: .*)/g)].map((m) => m[1] as string);
  if (status !== 0 && errors.length === 0)
    throw new Error(`tsc exited ${status}: ${stdout}${stderr}`);
  return errors;
}
