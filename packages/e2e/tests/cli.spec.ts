import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { browserScenarioCases } from "@kumikijs/examples";
import { expect, test } from "@playwright/test";

const run = promisify(execFile);

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src", "cli.ts");

/** A fixture whose clicks read each control in the page before they act on it. */
const FIXTURE = browserScenarioCases().find((c) => c.label === "42-choice-controls");
if (!FIXTURE) throw new Error("the 42-choice-controls browser fixture is missing");
const { kumiki: APP, scenario: SCENARIO } = FIXTURE;

/**
 * The ways `kumiki-e2e`'s TypeScript gets loaded, with the flags Node takes for each. tsx is the
 * loader that injects `__name` calls.
 */
const LOADERS: Array<[string, string[]]> = [
  ["Node's own type stripping", []],
  ["tsx", ["--import", "tsx"]],
];

for (const [loader, flags] of LOADERS) {
  test(`kumiki-e2e loaded by ${loader} passes a fixture whose clicks read the control`, async () => {
    test.setTimeout(60_000);
    const { stdout, stderr } = await run(process.execPath, [...flags, CLI, APP, SCENARIO], {
      cwd: PACKAGE,
    }).catch((error: { stdout?: string; stderr?: string }) => ({
      stdout: error.stdout ?? "",
      stderr: error.stderr ?? String(error),
    }));
    expect(stdout, stderr).toContain("browser scenario passed");
  });
}
