import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseCapabilityManifest } from "./capabilities.ts";
import { FILE_MARK, joinFiles } from "./program-files.ts";

export { parseEpisodeLogText } from "./episode-log.ts";

/** Whether `path` is a program in several files: a directory, whose name ends in `.kumiki`. */
export function isProgramDirectory(path: string): boolean {
  return (
    path.endsWith(".kumiki") &&
    // A bundler's id for a module that is on no disk, which `statSync` throws on.
    !path.includes("\0") &&
    statSync(path, { throwIfNoEntry: false })?.isDirectory() === true
  );
}

/**
 * Whether a program directory's file at `path`, from the directory, is one of the program: a
 * `.kumiki` file that is not hidden, as the lock and backup files of editors are.
 */
export function isProgramFilePath(path: string): boolean {
  return path.endsWith(".kumiki") && !path.split("/").some((name) => name.startsWith("."));
}

/**
 * The program directories, going by their names, that what is at `path` belongs to: as one of their
 * files, or as a directory of them that is a program too. The nearest is first.
 */
export function programsAround(path: string): string[] {
  const out: string[] = [];
  for (let dir = dirname(path); dirname(dir) !== dir; dir = dirname(dir)) {
    if (dir.endsWith(".kumiki") && isProgramFilePath(pathFrom(dir, path))) out.push(dir);
  }
  return out;
}

const pathFrom = (dir: string, path: string): string => relative(dir, path).split(sep).join("/");

/** The files of the program directory `dir`, at any depth, as paths from it. */
export function programFilePaths(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => pathFrom(dir, join(e.parentPath, e.name)))
    .filter(
      (path) =>
        isProgramFilePath(path) &&
        statSync(join(dir, path), { throwIfNoEntry: false })?.isFile() === true,
    );
}

/** The text of the program at `path`: a file's, or a program directory's files joined. */
export function readProgram(path: string): string {
  if (!isProgramDirectory(path)) {
    const text = readFileSync(path, "utf8");
    if (text.startsWith(FILE_MARK)) {
      throw new Error(`${path} starts with the control character U+001C, which no program does`);
    }
    return text;
  }
  return joinFiles(
    programFilePaths(path).map((file) => ({
      path: file,
      text: readFileSync(join(path, file), "utf8"),
    })),
  );
}

/**
 * The directory what a program names is found from, such as an episode log or the nearest
 * `kumiki.caps.json`: the one its files are in.
 */
function directoryOf(programPath: string): string {
  return isProgramDirectory(programPath) ? programPath : dirname(programPath);
}

/** The runtime bundle's file: what `nodeRuntimeBundleReader` reads, and what a module can import. */
export function nodeRuntimeBundlePath(): string {
  return createRequire(import.meta.url).resolve("@kumikijs/runtime/bundle");
}

export function nodeRuntimeBundleReader(): string {
  return readFileSync(nodeRuntimeBundlePath(), "utf8");
}

export function nodeEpisodeLogReader(kumikiFilePath: string): (relPath: string) => string {
  const baseDir = directoryOf(kumikiFilePath);
  return (relPath: string) => readFileSync(join(baseDir, relPath), "utf8");
}

/** Thrown when a `kumiki.caps.json` exists but is malformed. */
export class CapabilityManifestError extends Error {}

export type CapabilityLookup = {
  /** The directories consulted, nearest first — what a diagnostic reports. */
  searched: string[];
} & ({ manifestPath: string; capabilities: string[] } | { manifestPath: null; capabilities: [] });

/** Where the search stops: a project root has a `package.json`. */
function isProjectRoot(dir: string): boolean {
  return existsSync(join(dir, "package.json"));
}

export function resolveCapabilityManifest(kumikiFilePath: string): CapabilityLookup {
  const searched: string[] = [];
  let dir = directoryOf(resolve(kumikiFilePath));
  for (;;) {
    searched.push(dir);
    const manifestPath = join(dir, "kumiki.caps.json");
    if (existsSync(manifestPath)) {
      return { capabilities: readManifest(manifestPath), manifestPath, searched };
    }
    const parent = dirname(dir);
    if (isProjectRoot(dir) || parent === dir) {
      return { capabilities: [], manifestPath: null, searched };
    }
    dir = parent;
  }
}

function readManifest(manifestPath: string): string[] {
  let text: string;
  try {
    text = readFileSync(manifestPath, "utf8");
  } catch (e) {
    throw new CapabilityManifestError(`${manifestPath}: cannot read — ${(e as Error).message}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new CapabilityManifestError(`${manifestPath}: invalid JSON — ${(e as Error).message}`);
  }
  const result = parseCapabilityManifest(raw);
  if (!result.ok) throw new CapabilityManifestError(`${manifestPath}: ${result.error}`);
  return result.manifest.capabilities;
}

export function describeCapabilitySearch(lookup: CapabilityLookup): string {
  return lookup.manifestPath === null
    ? `no kumiki.caps.json found (searched: ${lookup.searched.join(", ")})`
    : `registered capabilities come from ${lookup.manifestPath}`;
}

export function resolveCapabilities(kumikiFilePath: string): string[] {
  return resolveCapabilityManifest(kumikiFilePath).capabilities;
}

const ICON_REGISTRY_CACHE = new Map<string, Record<string, string> | null>();
export async function resolveBuiltinIcons(
  kumikiFilePath: string,
): Promise<Record<string, string> | null> {
  const baseDir = directoryOf(kumikiFilePath);
  if (ICON_REGISTRY_CACHE.has(baseDir)) return ICON_REGISTRY_CACHE.get(baseDir) ?? null;
  let resolved: string;
  try {
    const require = createRequire(join(baseDir, "_"));
    resolved = require.resolve("@kumikijs/icons");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "MODULE_NOT_FOUND") {
      console.error(`@kumikijs/icons resolution failed: ${(e as Error).message}`);
    }
    ICON_REGISTRY_CACHE.set(baseDir, null);
    return null;
  }
  try {
    const mod = (await import(pathToFileURL(resolved).href)) as {
      ALL_ICONS?: Record<string, unknown>;
    };
    const all = mod.ALL_ICONS;
    if (!all || typeof all !== "object") {
      console.error(`@kumikijs/icons at ${resolved}: missing or invalid ALL_ICONS export`);
      ICON_REGISTRY_CACHE.set(baseDir, null);
      return null;
    }
    const filtered: Record<string, string> = {};
    for (const [k, v] of Object.entries(all)) {
      if (typeof v === "string") filtered[k] = v;
    }
    ICON_REGISTRY_CACHE.set(baseDir, filtered);
    return filtered;
  } catch (e) {
    console.error(`@kumikijs/icons import failed: ${(e as Error).message}`);
    ICON_REGISTRY_CACHE.set(baseDir, null);
    return null;
  }
}
