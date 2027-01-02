import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  BUILTIN_TILES,
  CORE_PARTS,
  isPerTileFamily,
  TILE_FAMILY,
  type TileFamily,
} from "@kumikijs/compiler";
import * as parts from "@kumikijs/runtime/parts";
import { describe, expect, it } from "vitest";
import { thrownBy } from "./helpers/thrown.ts";

const runtimeDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "runtime");

type Target = string | { readonly import?: string };
const published: Record<string, Target> = JSON.parse(
  readFileSync(join(runtimeDir, "package.json"), "utf8"),
).publishConfig.exports;

// A pattern such as `./modules/*` names no one file; modular-build.test.ts loads those.
const entries = Object.entries(published).flatMap(([subpath, target]) => {
  const file = typeof target === "string" ? target : target.import;
  return file && !file.includes("*") ? [{ subpath, file }] : [];
});

const importBuilt = (file: string): Promise<Record<string, unknown>> =>
  import(pathToFileURL(join(runtimeDir, file)).href);

const camelCase = (kind: string): string =>
  kind.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

const names = (mod: object): string[] => Object.keys(mod).sort();

// Dev `exports` resolve to src, so a broken tsdown entry or `publishConfig` target would stay
// green until a published consumer, such as the compiler's parser, failed to import it.
describe("the runtime's published entry points", () => {
  it("include the subpaths the compiler and the apps it compiles import", () => {
    expect(entries.map((e) => e.subpath)).toEqual(
      expect.arrayContaining([
        ".",
        "./parts",
        "./built-in-breakpoints",
        "./positive-int",
        "./route-target",
        "./stdlib",
        "./text-distance",
        "./theme-tokens",
        "./variant-tag",
      ]),
    );
  });

  it.each(entries)("$subpath loads from $file with the names its dev export has", async (e) => {
    const built = await importBuilt(e.file);
    const dev: object = await import(`@kumikijs/runtime${e.subpath.slice(1)}`);
    expect(names(built).length).toBeGreaterThan(0);
    expect(names(built)).toEqual(names(dev));
  });

  // The runtime keeps state in its modules, so a page that imports two entry points has to get one
  // copy of what they have in common.
  it("share one copy of the runtime", async () => {
    const [index, parts, stdlib] = await Promise.all(
      ["./dist/index.js", "./dist/parts.js", "./dist/stdlib.js"].map(importBuilt),
    );
    const shared = names(parts as object).filter((name) => name in (index as object));
    expect(shared).toEqual(expect.arrayContaining(["installToast", "layoutTiles", "routing"]));
    // The package's own `mountCore` hands the core every part, and is not the core's.
    for (const name of shared.filter((shared) => shared !== "mountCore")) {
      expect(parts?.[name], name).toBe(index?.[name]);
    }
    const panic = thrownBy(() => (stdlib as { panic: (message: string) => never }).panic("up"));
    expect((index as { isPanic: (e: unknown) => boolean }).isPanic(panic)).toBe(true);
  });
});

describe("the runtime's parts", () => {
  it.each([
    ...BUILTIN_TILES,
  ])("have the renderer and the patcher codegen imports for %s", (tile) => {
    const family = TILE_FAMILY[tile] as TileFamily;
    const [renderer, patcher] = isPerTileFamily(family)
      ? [`${camelCase(tile)}Tile`, `${camelCase(tile)}Patcher`]
      : [`${family}Tiles`, `${family}Patchers`];
    expect(parts).toHaveProperty(renderer);
    expect(parts).toHaveProperty(patcher);
  });

  // An app is given one of three as its `pageHead`, by how much its pages say of themselves.
  const { pageHead: _, ...named } = CORE_PARTS;
  it.each([
    ...Object.keys(named),
    "showMeta",
    "titlePages",
    "describePages",
  ])("have the core's optional part %s", (part) => {
    expect(parts).toHaveProperty(part);
  });
});
