import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { isProgramDirectory } from "@kumikijs/compiler/node";
import { type Package, exports as targetsOf } from "resolve.exports";

/** What Vite's configuration says of how an import is resolved. */
export type ImportRules = {
  root: string;
  /** The conditions a package's `exports` are read by. */
  conditions: readonly string[];
  preserveSymlinks: boolean;
};

/** How the dev server writes the URL of a file that is not under its root. */
const FS_URL = "/@fs/";

const PACKAGE_PATH = /^((?:@[^/]+\/)?[^@./][^/]*)\/(.+)$/;

/**
 * The program directory `source` imports, as `importer` writes it, which Vite resolves no import to;
 * null when it is not one. A path that is no directory of the disk is one of the project's root.
 */
export function importedDirectory(
  source: string,
  importer: string | undefined,
  rules: ImportRules,
): string | null {
  // A module another plugin makes up is in no directory.
  const from = importer !== undefined && isAbsolute(importer) ? dirname(importer) : rules.root;
  const candidates = source.startsWith(FS_URL)
    ? [resolve("/", source.slice(FS_URL.length))]
    : isAbsolute(source)
      ? [source, join(rules.root, source)]
      : [...inPackage(source, from, rules.conditions), resolve(from, source)];
  const found = candidates.find(isProgramDirectory);
  if (found === undefined) return null;
  // Vite watches nothing in `node_modules`, where a package of the workspace is a link.
  const real = rules.preserveSymlinks ? found : realpathSync(found);
  // A link can be what gives the directory a name in `.kumiki`.
  return isProgramDirectory(real) ? real : found;
}

/**
 * Where the package `name` that a module in `from` imports is installed, if it is. It looks where
 * Vite does: Node looks in `NODE_PATH` too, and takes the name of a module of its own for that one.
 */
export function installedPackage(name: string, from: string): string | undefined {
  const at = join(from, "node_modules", name);
  if (existsSync(join(at, "package.json"))) return at;
  const parent = dirname(from);
  return parent === from ? undefined : installedPackage(name, parent);
}

/** Where `source` leads when a package's name starts it: by the `exports` of the package, if any. */
function inPackage(source: string, from: string, conditions: readonly string[]): string[] {
  const [, name, path] = PACKAGE_PATH.exec(source) ?? [];
  if (name === undefined || path === undefined) return [];
  const dir = installedPackage(name, from);
  if (dir === undefined) return [];
  const manifest: Package = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  if (!manifest.exports) return [join(dir, path)];
  try {
    return (targetsOf(manifest, path, { conditions, unsafe: true }) ?? []).map((at) =>
      join(dir, at),
    );
  } catch {
    // The package does not export the path, which Vite says of the import it is left with.
    return [];
  }
}
