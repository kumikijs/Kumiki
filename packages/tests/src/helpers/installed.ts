import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packagesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** What `npm i kumiki @kumikijs/icons` brings in of this repository, by directory. */
const INSTALLED = ["kumiki", "cli", "compiler", "runtime", "vite", "icons"] as const;

type Manifest = {
  name: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

const manifestIn = (dir: string): Manifest =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;

/** Through a shell, since on Windows pnpm is usually a `.cmd` shim, which nothing else can start. */
function run(command: string, cwd: string): void {
  const done = spawnSync(command, { cwd, encoding: "utf8", shell: true });
  if (done.status !== 0) {
    throw done.error ?? new Error(`${command}:\n${done.stdout}${done.stderr}`);
  }
}

/**
 * A project with this repository's packages installed as npm installs them: each is the tarball a
 * publish would send, so its `exports` are the published ones and not the workspace's. Their
 * dependencies from outside the repository are links to the workspace's own copies.
 */
export function installPacked(): { dir: string; bin: string; remove: () => void } {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "kumiki-installed-"));
  const modules = join(dir, "node_modules");
  const names = new Set(INSTALLED.map((p) => manifestIn(join(packagesDir, p)).name));
  const linked = new Set<string>();
  for (const p of INSTALLED) {
    const source = join(packagesDir, p);
    const { name, dependencies, peerDependencies } = manifestIn(source);
    mkdirSync(join(modules, name), { recursive: true });
    run(`pnpm pack --out "${join(dir, `${p}.tgz`)}"`, source);
    // Named from `dir`: GNU tar reads the colon of a Windows drive as the end of a host name.
    run(`tar -xzf ${p}.tgz -C node_modules/${name} --strip-components=1`, dir);
    for (const dep of Object.keys({ ...dependencies, ...peerDependencies })) {
      if (names.has(dep) || linked.has(dep)) continue;
      linked.add(dep);
      const link = join(modules, dep);
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(realpathSync(join(source, "node_modules", dep)), link, "junction");
    }
  }
  return {
    dir,
    bin: join(modules, "kumiki", "dist", "kumiki.js"),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/**
 * A project of `files` that has of the packages in `installed` only `dependencies`, as pnpm lays
 * one out: what those depend on themselves is where they are, and not in the project.
 */
export function projectOf(
  installed: string,
  dependencies: readonly string[],
  files: Record<string, string>,
): { dir: string; remove: () => void } {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "kumiki-project-"));
  for (const name of dependencies) {
    const link = join(dir, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(realpathSync(join(installed, "node_modules", name)), link, "junction");
  }
  for (const [name, source] of Object.entries(files)) writeFileSync(join(dir, name), source);
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}
