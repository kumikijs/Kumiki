import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
);

const ERROR = /^(?:.+\(\d+,\d+\): )?error (TS\d+): (.*)$/;

/**
 * What `tsc` reports of `file`, checked strictly and alone: one `TS<code>: <message>` a diagnostic.
 * The compiler is run as a command, which every TypeScript has; what a program may call of it differs
 * from one major version to the next.
 */
export function tscErrors(file: string): string[] {
  const run = spawnSync(
    process.execPath,
    [
      TSC,
      "--ignoreConfig",
      "--noEmit",
      "--strict",
      "--target",
      "ES2022",
      "--module",
      "ESNext",
      "--moduleResolution",
      "Bundler",
      "--skipLibCheck",
      "--pretty",
      "false",
      file,
    ],
    { encoding: "utf8" },
  );
  if (run.error !== undefined) throw run.error;
  const errors: string[] = [];
  for (const line of run.stdout.split(/\r?\n/)) {
    const error = ERROR.exec(line);
    if (error !== null) {
      errors.push(`${error[1]}: ${error[2]}`);
    } else if (/^\s+\S/.test(line) && errors.length > 0) {
      // The rest of a message that runs over several lines is indented under its first.
      errors.push(`${errors.pop()} ${line.trim()}`);
    }
  }
  // A compiler that did not run has found no error either.
  if (run.status !== 0 && errors.length === 0) {
    throw new Error(`tsc exited ${run.status} and reported no error: ${run.stdout}${run.stderr}`);
  }
  return errors;
}
