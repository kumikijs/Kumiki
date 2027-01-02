import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { type CapabilityLookup, parseCapabilityManifest } from "./capabilities.ts";
import { namesBuiltinIcon } from "./compile.ts";
import { FILE_MARK, joinFiles } from "./program-files.ts";

export { parseEpisodeLogText } from "./episode-log.ts";
export type { CapabilityLookup };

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

/** Where the search stops: a project root has a `package.json`. */
function isProjectRoot(dir: string): boolean {
  return existsSync(join(dir, "package.json"));
}

/** Whether `dir` is one where each user of the machine keeps files of their own, as `/tmp` is. */
const isShared = (dir: string): boolean =>
  ((statSync(dir, { throwIfNoEntry: false })?.mode ?? 0) & 0o1000) !== 0;

/** Whether `dir` is within a project, which none is that reaches it through a shared directory. */
function isInProject(dir: string): boolean {
  if (isShared(dir)) return false;
  const parent = dirname(dir);
  return isProjectRoot(dir) || (parent !== dir && isInProject(parent));
}

/** Where a file that goes with a program was found. */
type Found = {
  /** Undefined where there is none. */
  path: string | undefined;
  /** It is above the program, and no `package.json` is beside it or above it. */
  outsideProject: boolean;
  /** The directories looked in, nearest first. */
  searched: string[];
};

/**
 * Finds the first of `names` that is beside the program at `kumikiFilePath`, or else in a directory
 * above it, up to the one that has the `package.json` of its project.
 */
function findFor(kumikiFilePath: string, names: readonly string[]): Found {
  const searched: string[] = [];
  const programPath = resolve(kumikiFilePath);
  const programDirs = [directoryOf(programPath), dirname(programPath)];
  let dir = directoryOf(programPath);
  for (;;) {
    searched.push(dir);
    const path = names.map((name) => join(dir, name)).find((file) => existsSync(file));
    const parent = dirname(dir);
    if (path !== undefined || isProjectRoot(dir) || parent === dir) {
      const outsideProject = path !== undefined && !programDirs.includes(dir) && !isInProject(dir);
      return { path, outsideProject, searched };
    }
    dir = parent;
  }
}

export function resolveCapabilityManifest(kumikiFilePath: string): CapabilityLookup {
  const { path, outsideProject, searched } = findFor(kumikiFilePath, ["kumiki.caps.json"]);
  return path === undefined
    ? { capabilities: [], manifestPath: null, searched }
    : { capabilities: readManifest(path), manifestPath: path, outsideProject, searched };
}

/** What a file of providers is called, which may be one of JavaScript too. */
export const PROVIDERS_FILE = "kumiki.providers.ts";

/**
 * The file of the providers that the pages of the program at `kumikiFilePath` are given, or `null`
 * without one. It is run, so one above the program is taken only within the program's project.
 */
export function resolveProvidersFile(kumikiFilePath: string): string | null {
  const names = [PROVIDERS_FILE, PROVIDERS_FILE.replace(/ts$/, "js")];
  const { path, outsideProject } = findFor(kumikiFilePath, names);
  return path === undefined || outsideProject ? null : path;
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

export function resolveCapabilities(kumikiFilePath: string): string[] {
  return resolveCapabilityManifest(kumikiFilePath).capabilities;
}

/** The built-in icon set, or why there is none, as `check` and `compile` take it. */
export type BuiltinIcons =
  | { icons: Record<string, string>; iconNames: string[] }
  | { iconSetMissing: string };

const ICON_SET = "@kumikijs/icons";

/**
 * The icon set `source` is drawn with: the one the project of the program at `kumikiFilePath` has,
 * and otherwise the one this toolchain came with. No set is read for a program that names no icon of
 * one, and without a path no module of any project is run to find it.
 */
export async function resolveBuiltinIcons(
  source: string,
  kumikiFilePath?: string,
): Promise<BuiltinIcons> {
  if (!namesBuiltinIcon(source)) return { icons: {}, iconNames: [] };
  let own: string | null = null;
  try {
    if (kumikiFilePath !== undefined) own = projectIconSet(directoryOf(kumikiFilePath));
    const { ALL_ICONS } =
      own === null ? await import("@kumikijs/icons") : await import(pathToFileURL(own).href);
    if (!ALL_ICONS || typeof ALL_ICONS !== "object") throw new Error("it exports no ALL_ICONS");
    const icons = Object.fromEntries(
      Object.entries(ALL_ICONS).filter((e): e is [string, string] => typeof e[1] === "string"),
    );
    return { icons, iconNames: Object.keys(icons) };
  } catch (e) {
    const reason = reasonOf(e);
    return { iconSetMissing: own === null ? reason : `${own}: ${reason}` };
  }
}

/** The file of the icon set that `dir` resolves, or null where the project has none. */
function projectIconSet(dir: string): string | null {
  const require = createRequire(resolve(dir, "_"));
  try {
    return require.resolve(ICON_SET);
  } catch (e) {
    const installed = (require.resolve.paths(ICON_SET) ?? [])
      .map((path) => join(path, ICON_SET))
      .find((path) => existsSync(join(path, "package.json")));
    // The same code says that there is no such package, and that the one there has no such file.
    if (installed === undefined && (e as NodeJS.ErrnoException).code === "MODULE_NOT_FOUND") {
      return null;
    }
    throw new Error(`${installed ?? ICON_SET}: ${reasonOf(e)}`, { cause: e });
  }
}

/** What `e` says, without the stack of modules Node lists below it. */
function reasonOf(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return message.split("\n", 1)[0] ?? message;
}
