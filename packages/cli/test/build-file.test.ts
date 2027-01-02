import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildFile } from "@kumikijs/cli";
import { CapabilityManifestError } from "@kumikijs/compiler/node";
import { describe, expect, it } from "vitest";
import { seed } from "./helpers/files.ts";
import {
  CLEAN,
  CUSTOM_CAP_SRC,
  FIXABLE,
  UNPARSABLE,
  UNPARSABLE_MESSAGE,
} from "./helpers/sources.ts";

/** Where a build of `file` is told to write: a directory beside it, which is not there yet. */
const outOf = (file: string): string => join(dirname(file), "out");

/** `source` beside a `kumiki.caps.json` that is no JSON; the program's path and the manifest's. */
function underBrokenManifest(source: string): { file: string; manifest: string } {
  const file = seed(source);
  const manifest = join(dirname(file), "kumiki.caps.json");
  writeFileSync(manifest, "{");
  return { file, manifest };
}

describe("buildFile", () => {
  it.each([
    ["beside app.js", {}, ["core", "stdlib", "tiles-layout", "tiles-text-heading"], ["runtime"]],
    ["linked into app.js", { bundle: true, hash: false }, [], []],
  ])("answers the runtime modules it wrote %s", async (_, options, modules, beside) => {
    const file = seed(CLEAN);
    const report = await buildFile(file, outOf(file), options);
    expect(report).toEqual({
      kind: "ok",
      warnings: [],
      script: "app.js",
      companions: ["index.html"],
      modules,
      linked: 4,
      copied: false,
    });
    expect(readdirSync(outOf(file)).sort()).toEqual(["app.js", "index.html", ...beside]);
  });

  it.each([
    [
      "does not lex",
      'slot s : Text = "a\n',
      {
        code: "E0000",
        kind: "parse-error",
        message: "Unterminated string",
        pos: { line: 1, col: 17 },
      },
      { code: "E0003" },
    ],
    [
      "does not parse",
      UNPARSABLE,
      {
        code: "E0000",
        kind: "parse-error",
        message: UNPARSABLE_MESSAGE,
        pos: { line: 2, col: 1 },
      },
      { code: "E0003" },
    ],
    ["does not check", FIXABLE, { code: "E0103", kind: "undef-ref" }],
  ])("answers the diagnostics of a program that %s, and writes nothing", async (_, source, ...errors) => {
    const file = seed(source);
    const report = await buildFile(file, outOf(file));
    expect(report).toEqual({
      kind: "fail",
      warnings: [],
      errors: errors.map((e) => expect.objectContaining(e)),
    });
    expect(existsSync(outOf(file))).toBe(false);
  });

  it("rejects under a capability manifest it cannot read, naming it, and writes nothing", async () => {
    const { file, manifest } = underBrokenManifest(CUSTOM_CAP_SRC);
    const rejection: unknown = await buildFile(file, outOf(file)).catch((e: unknown) => e);
    expect(rejection).toBeInstanceOf(CapabilityManifestError);
    expect(rejection).toHaveProperty(
      "message",
      expect.stringContaining(`${manifest}: invalid JSON`),
    );
    expect(existsSync(outOf(file))).toBe(false);
  });

  it("builds against the capabilities it is handed, and reads no manifest for them", async () => {
    const { file } = underBrokenManifest(CUSTOM_CAP_SRC);
    const report = await buildFile(file, outOf(file), {}, ["telemetry.track"]);
    expect(report.kind).toBe("ok");
  });
});
