import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, posix, resolve } from "node:path";
import { compile, type KumikiError, type RegisteredCapabilities } from "@kumikijs/compiler";
import {
  readProgram,
  resolveBuiltinIcons,
  resolveCapabilityManifest,
  resolveProvidersFile,
} from "@kumikijs/compiler/node";
import type { PageMeta } from "@kumikijs/runtime/head-html";
import type { Command } from "commander";
import type { Rolldown } from "vite";
import { explainHint, formatDiagnostic } from "../diagnostic.ts";
import { headLines, htmlTag, metaOf } from "../page-html.ts";
import { bundleProviders, providerProblems } from "../providers.ts";
import { copyPublicFiles, missingFiles, publicDirOf, refuseNamesakes } from "../public-files.ts";
import { vitesRolldown } from "../vites-rolldown.ts";
import { BASE_OPTION, parseBase } from "./_shared/base.ts";
import { capsFor } from "./_shared/caps.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const require = createRequire(import.meta.url);

const USAGE =
  "Usage: kumiki build <file> <outdir> [--module] [--minify] [--bundle] [--hash | --no-hash] [--fallback <name>] [--base <path>]";

function readRuntimeModule(name: string): string {
  const modulePath = require.resolve(`@kumikijs/runtime/modules/${name}.js`);
  return readFileSync(modulePath, "utf8");
}

/**
 * The page that runs the `script` of the build. `base` is a path the URL parser wrote, so `&` is the
 * one character of it an attribute escapes.
 */
function buildHtml(base: string, meta: PageMeta, script: string): string {
  const root = base.replaceAll("&", "&amp;");
  return `<!doctype html>
${htmlTag(meta)}
<head>
  <meta charset="utf-8" />
  <base href="${root}">
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${headLines(meta, "Kumiki App")}
</head>
<body>
  <div id="root"></div>
  <script type="module" src="${root}${script}"></script>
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
  /**
   * Put a hash of what is in a script in its name, so that a cache never takes an old one for a new
   * one. Default: with `minify` and `bundle`, but for a module, which is imported by its name.
   */
  hash?: boolean;
  /** Write the page under this name too, for a host that serves one where it has no file. */
  fallback?: string;
  /** The path the app is served under, with a slash at both ends. Default: the root of its origin. */
  base?: string;
};

/** Why no build takes `options` together, if none does. */
export function refusedOptions({ module, hash, fallback }: BuildOptions): string | undefined {
  if (module && hash) return "a module is imported by its name, which a hash would change";
  if (module && fallback !== undefined) return "a module has no page to write a fallback of";
  if (fallback !== undefined && !/^(?!index[.])[\w.-]+[.]html$/.test(fallback)) {
    return `a fallback is a page beside index.html, such as 404.html, and not "${fallback}"`;
  }
  return undefined;
}

/** A file a build writes, as content. `yields` leaves one of its name that is there already. */
type Artifact = { path: string; content: string; yields?: boolean };

/** What the app's own script is called among the scripts of a build. */
const APP = "app";

/** What the script of the page's providers is called. */
const PROVIDERS = "providers";

/** What the names of the runtime's start with. */
const RUNTIME = "runtime/";

/** The scripts of a build by name: the app's, its providers', and `runtime/<name>` for the runtime. */
type Scripts = ReadonlyMap<string, Artifact>;

const scriptsNamed = (contents: Readonly<Record<string, string>>): Scripts =>
  new Map(
    Object.entries(contents).map(([name, content]) => [name, { path: `${name}.js`, content }]),
  );

/**
 * What goes with a module: its types, and what tells Node and a bundler that its files are ES
 * modules, whatever the project around them says of its own.
 */
const moduleCompanions = (): Artifact[] => [
  { path: "app.d.ts", content: moduleTypes() },
  { path: "package.json", content: '{ "type": "module" }\n', yields: true },
];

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
 * Links the app with the runtime modules it imports, and so cuts them down to what the app uses.
 * `bundle` puts all of it in the app's script; otherwise each module stays a file of its own. The
 * names stay as they are, unless `hash` puts all of them in `assets/`, each under a name that only
 * what is in it has.
 */
async function link(
  scripts: Scripts,
  { bundle, minify, hash }: { bundle: boolean; minify: boolean; hash: boolean },
): Promise<Scripts> {
  const { rolldown } = await vitesRolldown();
  const files = new Map([...scripts].map(([name, s]) => [`${LINK_ROOT}/${name}.js`, s.content]));
  const build = await rolldown({
    input: `${LINK_ROOT}/${APP}.js`,
    cwd: LINK_ROOT,
    platform: "browser",
    plugins: [served(files)],
  });
  try {
    const { output } = await build.generate({
      format: "esm",
      minify,
      entryFileNames: hash ? "assets/[name]-[hash].js" : "[name].js",
      ...(bundle ? {} : { preserveModules: true, preserveModulesRoot: LINK_ROOT }),
    });
    const linked = new Map(
      output.flatMap((o) =>
        o.type === "chunk" ? [[o.name, { path: o.fileName, content: o.code }] as const] : [],
      ),
    );
    if (!linked.has(APP) || [...linked.keys()].some((name) => !scripts.has(name))) {
      throw new Error(
        `kumiki build: the linker answered ${[...linked.keys()].join(", ") || "nothing"} for ${[...scripts.keys()].join(", ")}`,
      );
    }
    return linked;
  } finally {
    await build.close();
  }
}

/**
 * What a build wrote: the app's `script`, the files that go with it, and the runtime modules beside
 * it, or how many it linked into it.
 */
export type BuildReport =
  | { kind: "fail"; warnings: KumikiError[]; errors: KumikiError[] }
  | {
      kind: "ok";
      warnings: KumikiError[];
      script: string;
      companions: string[];
      modules: string[];
      linked: number;
      /** Whether the files of `public/` are among them. */
      copied: boolean;
    };

/**
 * Builds the program at `inputPath` into `outdir`, against `capabilities`: by default those of the
 * `kumiki.caps.json` the program is under. A program that does not lex, parse or check writes
 * nothing, and the report holds its diagnostics. A program or a manifest that cannot be read
 * rejects, and so does a file of `public/` that has the name of one the build writes.
 */
export async function buildFile(
  inputPath: string,
  outdir: string,
  options: BuildOptions = {},
  capabilities: RegisteredCapabilities = resolveCapabilityManifest(inputPath),
): Promise<BuildReport> {
  const refused = refusedOptions(options);
  if (refused !== undefined) throw new Error(refused);
  const source = readProgram(inputPath);
  const base = options.base ?? "/";
  const icons = await resolveBuiltinIcons(source, inputPath);
  const providersFile = options.module ? null : resolveProvidersFile(inputPath);
  const result = compile(source, {
    base,
    runtimeSpecifier: "./runtime/core.js",
    runtimeModulesDir: "./runtime",
    exportApp: options.module === true,
    ...(providersFile === null ? {} : { providersModule: `./${PROVIDERS}.js` }),
    capabilities,
    ...icons,
  });
  if (result.kind === "fail") return result;
  const { module = false, minify = false, bundle = false, fallback } = options;
  const hash = options.hash ?? (!module && (minify || bundle));
  const root = dirname(resolve(inputPath));
  const compiled = scriptsNamed({
    [APP]: result.js,
    ...(providersFile && {
      [PROVIDERS]: await bundleProviders(providersFile, root, "production"),
    }),
    ...Object.fromEntries(
      result.runtimeModules.map((name) => [RUNTIME + name, readRuntimeModule(name)]),
    ),
  });
  const scripts =
    minify || bundle || hash
      ? await link(compiled, { bundle, minify: minify || bundle, hash })
      : compiled;
  const script = scripts.get(APP)?.path ?? "";
  const page = module ? "" : buildHtml(base, metaOf(result.program), script);
  const companions = module
    ? moduleCompanions()
    : ["index.html", ...(fallback === undefined ? [] : [fallback])].map(
        (path): Artifact => ({ path, content: page }),
      );
  const files = [...companions, ...scripts.values()];

  const publicDir = publicDirOf(inputPath);
  const copied = !module && existsSync(publicDir) && publicDir !== resolve(outdir);
  if (copied) {
    refuseNamesakes(
      publicDir,
      files.map(({ path }) => path),
    );
  }
  mkdirSync(outdir, { recursive: true });
  if (copied) copyPublicFiles(publicDir, resolve(outdir));
  const written = files.filter(
    ({ path, yields }) => !(yields && existsSync(resolve(outdir, path))),
  );
  for (const { path, content } of written) {
    const file = resolve(outdir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  const ofPage = module
    ? []
    : [
        ...(await providerProblems(result.program, inputPath, capabilities, { isPage: true })),
        ...missingFiles(result.program, resolve(outdir), base),
      ];
  return {
    kind: "ok",
    warnings: [...result.warnings, ...ofPage],
    script,
    companions: written
      .filter((file) => companions.includes(file) || file === scripts.get(PROVIDERS))
      .map(({ path }) => path),
    modules: result.runtimeModules.filter((name) => scripts.has(RUNTIME + name)),
    linked: result.runtimeModules.length,
    copied,
  };
}

/** The files a build wrote into `outdir`, as `kumiki build` and the MCP server say it. */
export function describeBuild(
  { script, companions, modules, linked, copied }: Extract<BuildReport, { kind: "ok" }>,
  outdir: string,
  { minify }: BuildOptions,
): string {
  const wrote = `Wrote ${outdir}/${[...companions, script].join(", ")}`;
  const runtime =
    modules.length > 0
      ? `${minify ? " (minified)" : ""}, ${posix.join(posix.dirname(script), RUNTIME)} (${modules.join(", ")})`
      : ` (bundled, minified — ${linked} runtime modules linked in)`;
  return `${wrote}${runtime}${copied ? ", and the files of public/" : ""}`;
}

export async function buildCmd(
  inputArg: string,
  outdirArg: string,
  options: BuildOptions = {},
): Promise<void> {
  const inputPath = sourceFileArg(inputArg);
  const outdir = resolve(process.cwd(), outdirArg);
  const report = await buildFile(inputPath, outdir, options, capsFor(inputPath));
  const reported =
    report.kind === "fail" ? [...report.warnings, ...report.errors] : report.warnings;
  for (const line of [...reported.map(formatDiagnostic), ...explainHint(reported)]) {
    console.error(line);
  }
  if (report.kind === "fail") {
    process.exitCode = 1;
    return;
  }
  console.log(describeBuild(report, outdir, options));
}

export function registerBuild(program: Command): string {
  program
    .command("build")
    .description("Compile a program and write app.js + runtime/ + index.html into <outdir>")
    .argument("<file>", PROGRAM_ARG)
    .argument("<outdir>", "output directory")
    .option(
      "--module",
      "write a module that exports the app, for a page of your own to mount, with app.d.ts in place of index.html",
    )
    .option(
      "--minify",
      "minify app.js and cut runtime/ down to what the app uses (off by default — the debug loop reads app.js)",
    )
    .option("--bundle", "link app.js + runtime/ into one minified file (implies --minify)")
    .option(
      "--hash",
      "put a hash of what is in a script in its name, under assets/ (on with --minify and --bundle)",
    )
    .option("--no-hash", "keep the names app.js and runtime/ in a build that is minified")
    .option(
      "--fallback <name>",
      "write the page under this name too, such as 404.html, for a host that serves one where it has no file",
    )
    .option(...BASE_OPTION, parseBase)
    .allowExcessArguments(false)
    .action(async (input: string, outdir: string, options: BuildOptions) => {
      if (!input || !outdir) exitWithUsage(USAGE);
      const refused = refusedOptions(options);
      if (refused !== undefined) exitWithUsage(`kumiki build: ${refused}\n${USAGE}`);
      await buildCmd(input, outdir, options);
    });
  return USAGE;
}
