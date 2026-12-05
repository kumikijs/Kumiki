import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { feature } from "@kumikijs/examples";
import { expect, test } from "@playwright/test";

const run = promisify(execFile);

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src", "cli.ts");

/** A fixture whose clicks read each control in the page before they act on it. */
const APP = feature("132-toggle-bind");
const SCENARIO = APP.replace(/\.kumiki$/, ".browser.json");

/**
 * The ways `kumiki-e2e`'s TypeScript gets loaded, with the flags Node takes for each. tsx compiles
 * with esbuild's `keepNames`, which wraps each named function it keeps in a `__name` call.
 */
const LOADERS: Array<[string, string[]]> = [
  ["Node's own type stripping", []],
  ["tsx", ["--import", "tsx"]],
];

for (const [loader, flags] of LOADERS) {
  test(`kumiki-e2e loaded by ${loader} passes a fixture whose clicks read the control`, async () => {
    test.setTimeout(60_000);
    const { stdout } = await run(process.execPath, [...flags, CLI, APP, SCENARIO], {
      cwd: PACKAGE,
    }).catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? String(error) }));
    expect(stdout).toContain("browser scenario passed");
  });
}
