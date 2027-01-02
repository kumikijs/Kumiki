import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  BUILTIN_TILES,
  CORE_PARTS,
  isPerTileFamily,
  RUNTIME_MODULE_IMPORTS,
  TILE_FAMILY,
  type TileFamily,
  tileModule,
} from "@kumikijs/compiler";
import {
  collectionTiles,
  inputTiles,
  layoutTiles,
  mediaTiles,
  overlayTiles,
  statusTiles,
  textTiles,
} from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { TMP_ROOT } from "./helpers/load.ts";
import { modulesDir, moduleUrl } from "./helpers/modular.ts";

// Each example, compiled in modular mode, is checked in modular-build-examples-<n>.test.ts.

const RUNTIME_FAMILIES: Record<TileFamily, Record<string, unknown>> = {
  layout: layoutTiles,
  text: textTiles,
  input: inputTiles,
  collection: collectionTiles,
  overlay: overlayTiles,
  media: mediaTiles,
  status: statusTiles,
};

const builtModules = (): string[] =>
  readdirSync(modulesDir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => f.slice(0, -".js".length));

describe("compiler TILE_FAMILY ⇄ runtime tile modules", () => {
  it.each([...BUILTIN_TILES])("%s maps to the family whose module renders it", (tile) => {
    const family = TILE_FAMILY[tile];
    expect(family, `TILE_FAMILY is missing "${tile}"`).toBeDefined();
    expect(Object.keys(RUNTIME_FAMILIES[family as TileFamily])).toContain(tile);
  });

  it("the runtime renders no tile the compiler maps elsewhere or not at all", () => {
    const misplaced = Object.entries(RUNTIME_FAMILIES).flatMap(([family, renderers]) =>
      Object.keys(renderers)
        .filter((tile) => TILE_FAMILY[tile] !== family)
        .map((tile) => `${family}/${tile} → ${TILE_FAMILY[tile] ?? "unmapped"}`),
    );
    expect(misplaced).toEqual([]);
  });
});

describe("the runtime's dist/modules", () => {
  // `kumiki build` copies modules by name from the compiler's list, so a chunk the bundler
  // splits out under a generated name would ship as a dangling import; only an exact
  // comparison sees the extra file, since every expected name is still present.
  it("holds exactly the modules the compiler can ask for", () => {
    const expected = new Set<string>([
      "core",
      "stdlib",
      "testkit",
      "embed",
      "router",
      ...Object.values(CORE_PARTS),
      "effects-storage",
      "effects-indexed",
      "effects-device",
      "effects-http",
      "held-answers",
      "http-stream",
      "http-renewal",
      "sockets",
      "storage-watch",
      "effects-toast",
      "effects-confirm",
      ...(Object.keys(RUNTIME_FAMILIES) as TileFamily[])
        .filter((family) => !isPerTileFamily(family))
        .map((family) => `tiles-${family}`),
      ...[...BUILTIN_TILES]
        .filter((tile) => isPerTileFamily(TILE_FAMILY[tile]))
        .map((tile) => tileModule(tile) as string),
      ...Object.values(RUNTIME_MODULE_IMPORTS).flat(),
    ]);
    expect(builtModules().sort()).toEqual([...expected].sort());
  });

  it.each(
    builtModules(),
  )("%s loads from a directory of only the modules a build copies beside it", async (name) => {
    const dir = mkdtempSync(join(TMP_ROOT, "modules-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }));
    const copied = new Set(["core", "stdlib", name]);
    for (const from of copied) for (const to of RUNTIME_MODULE_IMPORTS[from] ?? []) copied.add(to);
    for (const module of copied) {
      copyFileSync(join(modulesDir, `${module}.js`), join(dir, `${module}.js`));
    }
    const url = pathToFileURL(join(dir, `${name}.js`)).href;
    await expect(import(/* @vite-ignore */ url)).resolves.toBeDefined();
  });

  it.each(
    [...BUILTIN_TILES].filter((tile) => isPerTileFamily(TILE_FAMILY[tile])),
  )("%s's module exports the renderer and patcher codegen imports", async (tile) => {
    const stem = tile.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
    const mod: Record<string, unknown> = await import(
      /* @vite-ignore */ moduleUrl(tileModule(tile) as string)
    );
    expect(typeof mod[`${stem}Tile`]).toBe("function");
    expect(typeof mod[`${stem}Patcher`]).toBe("function");
  });
});
