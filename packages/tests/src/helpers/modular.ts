import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { compile, EFFECT_HANDLERS_SHARED, PER_TILE_FAMILY_SHARED } from "@kumikijs/compiler";
import { resolveCapabilities } from "@kumikijs/compiler/node";
import { exampleLabel } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

/** The runtime's dist/modules, which a modular build imports from. */
export const modulesDir = dirname(require.resolve("@kumikijs/runtime/modules/core.js"));

/** The URL of the runtime's built module `name`, in its dist/modules. */
export const moduleUrl = (name: string): string =>
  pathToFileURL(join(modulesDir, `${name}.js`)).href;

/** Each of `files`, compiled in modular mode, imports exactly the runtime modules it declares. */
export function describeModularExamples(files: readonly string[]): void {
  describe("every example compiled in modular mode imports exactly the modules it declares", () => {
    const shared = new Set<string>([
      ...Object.values(PER_TILE_FAMILY_SHARED),
      EFFECT_HANDLERS_SHARED,
    ]);

    it.each(files.map((file) => ({ file, name: exampleLabel(file) })))("$name", async ({
      file,
    }) => {
      const result = compile(readFileSync(file, "utf8"), {
        runtimeSpecifier: "unused",
        runtimeModulesDir: "./runtime",
        capabilities: resolveCapabilities(file),
      });
      if (result.kind === "fail") throw new Error(`${file} failed to compile in modular mode`);

      const imported = new Set(
        [...result.js.matchAll(/from "\.\/runtime\/([\w-]+)\.js"/g)].map((m) => m[1] as string),
      );
      const declared = new Set(result.runtimeModules);
      expect([...imported].filter((mod) => !declared.has(mod))).toEqual([]);
      expect([...declared].filter((mod) => !imported.has(mod) && !shared.has(mod))).toEqual([]);
      for (const mod of declared) {
        await expect(import(/* @vite-ignore */ moduleUrl(mod))).resolves.toBeDefined();
      }
    });
  });
}
