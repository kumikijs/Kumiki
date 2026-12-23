import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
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

function run(command: string, args: readonly string[], cwd: string): void {
  const done = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (done.status !== 0) {
    throw done.error ?? new Error(`${command} ${args.join(" ")}:\n${done.stdout}${done.stderr}`);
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
    const target = join(modules, name);
    mkdirSync(target, { recursive: true });
    const tarball = join(dir, `${p}.tgz`);
    run("pnpm", ["pack", "--out", tarball], source);
    run("tar", ["-xzf", tarball, "-C", target, "--strip-components=1"], dir);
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
