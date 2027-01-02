import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { type KumikiError, type Program, writtenFiles } from "@kumikijs/compiler";

const isFile = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isFile() === true;

/** The directory of the files that a page of the program at `path` is served as they stand. */
export const publicDirOf = (path: string): string => join(dirname(resolve(path)), "public");

/** Copies what is in `from` into `to`, which may be a directory of it. */
export function copyPublicFiles(from: string, to: string): void {
  const copy = (dir: string, into: string): void => {
    if (dir === to) return;
    for (const name of readdirSync(dir)) {
      const file = join(dir, name);
      if (statSync(file).isDirectory()) {
        copy(file, join(into, name));
        continue;
      }
      mkdirSync(into, { recursive: true });
      copyFileSync(file, join(into, name));
    }
  };
  if (existsSync(from)) copy(from, to);
}

/** Throws where `dir` has a file of one of the `names`, which those of a build are. */
export function refuseNamesakes(dir: string, names: readonly string[]): void {
  const taken = names.filter((name) => existsSync(join(dir, name)));
  if (taken.length === 0) return;
  throw new Error(
    `${dir} has a file of the name of one that the build writes, so rename it: ${taken.join(", ")}`,
  );
}

const ORIGIN = "http://kumiki.invalid";

/** The path that a page served under `base` asks its own server for, or `null` for another's. */
function pathOn(url: string, base: string): string | null {
  if (!URL.canParse(url, ORIGIN + base)) return null;
  const { origin, pathname } = new URL(url, ORIGIN + base);
  if (origin !== ORIGIN) return null;
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/**
 * Warns (W0244) of each file that `program` writes out the URL of and `outdir`, which is served
 * under `base`, has not. One outside `base` is another's to serve, unless `outdir` has it.
 */
export function missingFiles(program: Program, outdir: string, base: string): KumikiError[] {
  const has = (path: string): boolean => isFile(join(outdir, path));
  return writtenFiles(program).flatMap(({ url, pos }) => {
    const path = url === "" ? null : pathOn(url, base);
    if (path === null) return [];
    const isUnderBase = path.startsWith(base);
    if (isUnderBase === has(isUnderBase ? path.slice(base.length) : path)) return [];
    const name = path.slice(isUnderBase ? base.length : 1);
    const why = isUnderBase
      ? `the build has no file for "${url}": it takes the files of public/, and there is no public/${name}`
      : `"${url}" is outside ${base}, where the app is served: public/${name} is at "${name}"`;
    return [{ code: "W0244", kind: "missing-file", severity: "warning", message: why, pos }];
  });
}

/** What a dev server serves as a module of the page: a script, a style, or what one imports. */
const MODULE_URL =
  /[.](?:[cm]?[jt]sx?|(?:s|p|post)?css|sass|less|styl(?:us)?)(?:[?]|$)|[?&]import(?:[&=]|$)/;

/**
 * The file beside the program, from the program's directory `root`, that `url` asks a dev server
 * under `base` for and that no build would have: one of no module, and not of `public/`.
 */
export function fileLeftOut(url: string, root: string, base: string): string | null {
  const path = pathOn(url, base);
  if (path === null || !path.startsWith(base) || MODULE_URL.test(url)) return null;
  const name = path.slice(base.length);
  const file = resolve(root, name);
  if (!file.startsWith(root + sep) || name.startsWith("node_modules/")) return null;
  return isFile(file) && !isFile(join(root, "public", name)) ? name : null;
}
