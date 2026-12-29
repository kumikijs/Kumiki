import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type CompileResult,
  compile,
  type KumikiError,
  LexError,
  ParseError,
  parseFailure,
  type RegisteredCapabilities,
} from "@kumikijs/compiler";
import { readProgram, resolveCapabilityManifest } from "@kumikijs/compiler/node";
import type { Command } from "commander";
import type { Rolldown } from "vite";
import { formatDiagnostic } from "../diagnostic.ts";
import { builtinIconSubset } from "../icons.ts";
import { BASE_OPTION, parseBase } from "./_shared/base.ts";
import { capsFor } from "./_shared/caps.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const require = createRequire(import.meta.url);

const USAGE =
  "Usage: kumiki build <input.kumiki> <outdir> [--module] [--minify] [--bundle] [--base <path>]";

function readRuntimeModule(name: string): string {
  const modulePath = require.resolve(`@kumikijs/runtime/modules/${name}.js`);
  return readFileSync(modulePath, "utf8");
}

/** `base` is a path the URL parser wrote, so `&` is the one character of it an attribute escapes. */
function buildHtml(base: string): string {
  const root = base.replaceAll("&", "&amp;");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Kumiki App</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 24px; background: #fafafa; color: #1a1a1a; }
    button { padding: 6px 12px; font-size: 16px; cursor: pointer; }
    h1 { margin: 0 0 12px; }
  </style>
</head>
<body>
  <base href="${root}">
  <div id="root"></div>
  <script type="module" src="${root}app.js"></script>
</body>
</html>
`;
}

/** The types of the `app.js` that a `--module` build writes. */
const moduleTypes = (): string =>
  readFileSync(require.resolve("@kumikijs/runtime/modules/app-module.d.ts"), "utf8");

export type BuildOptions = {
  /** Write a module that exports the app, for another page to mount, in place of a page. */
  module?: boolean;
  minify?: boolean;
  bundle?: boolean;
  /** The path the app is served under, with a slash at both ends. Default: the root of its origin. */
  base?: string;
};

/** A file that goes with `app.js`. `yields` leaves one of its name that is there already. */
type Companion = { name: string; content: string; yields?: boolean };

/** The files a build writes, as content — assembled before anything lands on disk. */
type Artifacts = {
  appJs: string;
  modules: Map<string, string>;
  companions: Companion[];
};

/**
 * What goes with a module: its types, and what tells Node and a bundler that its files are ES
 * modules, whatever the project around them says of its own.
 */
const moduleCompanions = (): Companion[] => [
  { name: "app.d.ts", content: moduleTypes() },
  { name: "package.json", content: '{ "type": "module" }\n', yields: true },
];

/**
 * The `rolldown` that Vite links with. Vite exposes no `rolldown()`, and its `build` would run its
 * own plugins, which rewrite text of the app that spells one of their placeholders. A `rolldown`
 * dependency of the CLI would be a second native copy wherever the two ranges part.
 */
async function vitesRolldown(): Promise<typeof Rolldown> {
  const fromVite = createRequire(require.resolve("vite/package.json"));
  return import(pathToFileURL(fromVite.resolve("rolldown")).href);
}

/**
 * Where the linker finds a build's files. It names each file it writes from its module's path and
 * reads a `#` or a `?` in one as the end of the name, so the path is none of the machine's.
 */
const LINK_ROOT = "/kumiki";

/** Serves `files` to the linker by path, and nothing from the disk. */
function served(files: ReadonlyMap<string, string>): Rolldown.Plugin {
  return {
    name: "kumiki-build",
    resolveId: (source, importer) =>
      importer === undefined ? source : posix.join(posix.dirname(importer), source),
    load(id) {
      const code = files.get(id);
      if (code === undefined) throw new Error(`kumiki build: no module at ${id} to link`);
      return code;
    },
  };
}

/**
 * Links the app with the runtime modules it imports, minified, and so cut down to what the app
 * uses. `bundle` puts all of it in `app.js`; otherwise each module stays a file of its own, under
 * the name it had.
 */
async function link(artifacts: Artifacts, bundle: boolean): Promise<Artifacts> {
  const { rolldown } = await vitesRolldown();
  const entry = `${LINK_ROOT}/app.js`;
  const files = new Map([[entry, artifacts.appJs]]);
  for (const [name, code] of artifacts.modules) files.set(`${LINK_ROOT}/runtime/${name}.js`, code);
  const build = await rolldown({ input: entry, platform: "browser", plugins: [served(files)] });
  try {
    const { output } = await build.generate({
      format: "esm",
      minify: true,
      ...(bundle ? {} : { preserveModules: true, preserveModulesRoot: LINK_ROOT }),
    });
    const written = new Map(
      output.flatMap((o) => (o.type === "chunk" ? [[o.fileName, o.code] as const] : [])),
    );
    const appJs = written.get("app.js");
    const modules = new Map(
      [...artifacts.modules.keys()].flatMap((name) => {
        const code = written.get(`runtime/${name}.js`);
        return code === undefined ? [] : [[name, code] as const];
      }),
    );
    if (appJs === undefined || written.size !== modules.size + 1) {
      const expected = bundle ? "app.js" : "app.js and the runtime modules it imports";
      throw new Error(
        `kumiki build: expected ${expected}, got ${[...written.keys()].join(", ") || "nothing"}`,
      );
    }
    return { ...artifacts, appJs, modules };
  } finally {
    await build.close();
  }
}

/**
 * What a build wrote: the files that go with `app.js`, and the runtime modules beside it, or how
 * many it linked into it.
 */
export type BuildReport =
  | { kind: "fail"; warnings: KumikiError[]; errors: KumikiError[] }
  | {
      kind: "ok";
      warnings: KumikiError[];
      companions: string[];
      modules: string[];
      linked: number;
    };

/**
 * Builds the program at `inputPath` into `outdir`, against `capabilities`: by default those of the
 * `kumiki.caps.json` the program is under. A program that does not lex, parse or check writes
 * nothing, and the report holds its diagnostics. A program or a manifest that cannot be read
 * rejects.
 */
export async function buildFile(
  inputPath: string,
  outdir: string,
  options: BuildOptions = {},
  capabilities: RegisteredCapabilities = resolveCapabilityManifest(inputPath),
): Promise<BuildReport> {
  const source = readProgram(inputPath);
  const base = options.base ?? "/";
  const baseOpts = {
    base,
    runtimeSpecifier: "./runtime/core.js",
    runtimeModulesDir: "./runtime",
    exportApp: options.module === true,
    capabilities,
  };
  let first: CompileResult;
  try {
    first = compile(source, baseOpts);
  } catch (e) {
    // The lexer and the parser throw where the checker reports.
    if (!(e instanceof LexError || e instanceof ParseError)) throw e;
    return { kind: "fail", warnings: [], errors: [parseFailure(e)] };
  }
  if (first.kind === "fail") return first;
  let result = first;
  const icons = await builtinIconSubset(inputPath, first.usedIcons);
  if (icons) {
    const second = compile(source, { ...baseOpts, icons });
    if (second.kind === "ok") result = second;
  }
  let artifacts: Artifacts = {
    appJs: result.js,
    modules: new Map(result.runtimeModules.map((m) => [m, readRuntimeModule(m)])),
    companions: options.module
      ? moduleCompanions()
      : [{ name: "index.html", content: buildHtml(base) }],
  };
  if (options.minify || options.bundle) {
    artifacts = await link(artifacts, options.bundle === true);
  }
  mkdirSync(outdir, { recursive: true });
  writeFileSync(resolve(outdir, "app.js"), artifacts.appJs);
  const companions = artifacts.companions.filter(
    ({ name, yields }) => !(yields && existsSync(resolve(outdir, name))),
  );
  for (const { name, content } of companions) writeFileSync(resolve(outdir, name), content);
  if (artifacts.modules.size > 0) {
    mkdirSync(resolve(outdir, "runtime"), { recursive: true });
    for (const [name, code] of artifacts.modules) {
      writeFileSync(resolve(outdir, "runtime", `${name}.js`), code);
    }
  }
  return {
    kind: "ok",
    warnings: first.warnings,
    companions: companions.map(({ name }) => name),
    modules: [...artifacts.modules.keys()],
    linked: result.runtimeModules.length,
  };
}

export async function buildCmd(
  inputArg: string,
  outdirArg: string,
  options: BuildOptions = {},
): Promise<void> {
  const inputPath = sourceFileArg(inputArg);
  const outdir = resolve(process.cwd(), outdirArg);
  const report = await buildFile(inputPath, outdir, options, capsFor(inputPath));
  for (const w of report.warnings) {
    console.error(formatDiagnostic(w));
  }
  if (report.kind === "fail") {
    for (const err of report.errors) {
      console.error(formatDiagnostic(err));
    }
    process.exitCode = 1;
    return;
  }
  const wrote = `Wrote ${outdir}/${[...report.companions, "app.js"].join(", ")}`;
  if (report.modules.length > 0) {
    console.log(
      `${wrote}${options.minify ? " (minified)" : ""}, runtime/ (${report.modules.join(", ")})`,
    );
    return;
  }
  console.log(`${wrote} (bundled, minified — ${report.linked} runtime modules linked in)`);
}

export function registerBuild(program: Command): string {
  program
    .command("build")
    .description("Compile a program and write app.js + runtime/ + index.html into <outdir>")
    .argument("[input]", PROGRAM_ARG)
    .argument("[outdir]", "output directory")
    .option(
      "--module",
      "write a module that exports the app, for a page of your own to mount, with app.d.ts in place of index.html",
    )
    .option(
      "--minify",
      "minify app.js and cut runtime/ down to what the app uses (off by default — the debug loop reads app.js)",
    )
    .option("--bundle", "link app.js + runtime/ into one minified file (implies --minify)")
    .option(...BASE_OPTION, parseBase)
    .allowExcessArguments(false)
    .action(
      async (
        input: string | undefined,
        outdir: string | undefined,
        options: { module?: boolean; minify?: boolean; bundle?: boolean; base?: string },
      ) => {
        if (!input || !outdir) exitWithUsage(USAGE);
        await buildCmd(input, outdir, {
          module: options.module === true,
          minify: options.minify === true,
          bundle: options.bundle === true,
          ...(options.base !== undefined ? { base: options.base } : {}),
        });
      },
    );
  return USAGE;
}
