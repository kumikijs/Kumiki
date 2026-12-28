import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";

const manifest: { version: string } = createRequire(import.meta.url)("../package.json");

describe("kumiki --version", () => {
  it.each(["--version", "-V"])("%s prints the version of the CLI's package", SPAWN, (flag) => {
    const { stdout, stderr, code } = runCli([flag]);
    expect({ stdout, stderr, code }).toEqual({
      stdout: `${manifest.version}\n`,
      stderr: "",
      code: 0,
    });
  });

  it("is listed in the help", SPAWN, () => {
    expect(runCli(["--help"]).out).toContain("-V, --version");
  });
});
