import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type CompileResult,
  compile,
  generateDts,
  type KumikiError,
  LexError,
  ParseError,
  type Pos,
  placeOf,
} from "@kumikijs/compiler";
import {
  type CapabilityLookup,
  CapabilityManifestError,
  isProgramDirectory,
  nodeRuntimeBundleReader,
  programFilePaths,
  programsAround,
  readProgram,
  resolveBuiltinIcons,
  resolveCapabilityManifest,
} from "@kumikijs/compiler/node";
import * as vite from "vite";
import {
  type Environment,
  normalizePath,
  type Plugin,
  type ResolvedConfig,
  type Rollup,
  type ViteDevServer,
} from "vite";
import { type ImportRules, importedDirectory, installedPackage } from "./program-import.ts";
import { undecodablePathFallback } from "./spa-fallback.ts";

export type KumikiPluginOptions = {
  /**
   * Inline the @kumikijs/runtime into each compiled module so it is self-contained.
   * Default: false — the module `import`s what its app uses of "@kumikijs/runtime", and the bundler ships that alone, once.
   *
   * Turning this on inlines all of it, and duplicates it as soon as anything else imports it, which the documented way to use this plugin does (`mount` / `defineKumikiElement` come from the same package), and each further `.kumiki` import adds another copy.
   * The copies do not merely take space — the runtime keeps module-level state, and the injected state-style sheet is found by DOM id while its sequence counter restarts per copy.
   * Use it only for a module that must stand alone with no runtime dependency.
   */
  bundle?: boolean;
  /**
   * Emit a sibling `<name>.kumiki.gen.ts` of typed helpers (`KumikiSlots` / `KumikiProviders`) for each compiled file, for type-safe provider authoring.
   * Written only when its contents change.
   * Default: false.
   */
  types?: boolean;
  /**
   * Promote a11y warnings (E07xx) to compile errors. Mirrors the dev-server `--strict-a11y` flag so violations surface in Vite's error overlay during development.
   * Default: false.
   */
  strictA11y?: boolean;
  /**
   * Promote unknown literal `icon(name="<x>")` to compile errors as `E0704 unknown-icon`.
   * Mirrors `kumiki check --strict-icons`.
   * The domain is `@kumikijs/icons` ∪ every `theme.icons` block in the source; dynamic `icon(name=expr)` calls stay unchecked.
   * Default: false (the runtime `[name]` placeholder is the fail-soft default).
   */
  strictIcons?: boolean;
  /**
   * Promote `ui.<ev>(Tile#id)` selectors whose `#id` cannot match any of the target tile's literal `{id: "..."}` props to `E0212 selector-id-mismatch`.
   * Mirrors `kumiki check --strict-selector-id`. Tiles with computed or missing `{id}` (where the runtime `_dispatch` filter is authoritative) stay unblocked.
   * Default: false.
   */
  strictSelectorId?: boolean;
  /**
   * Give each compiled slot a key of its type (`typeKey`), which a hot update in `kumiki dev`
   * compares to start a slot whose type changed at its initial value. `kumiki dev` turns it on;
   * nothing else reads the key.
   * Default: false.
   */
  slotTypeKeys?: boolean;
  /**
   * The path the app is served under, such as `/my-app/`, where that is not Vite's own `base`: a
   * `base` that only says where the project's assets are served leaves its pages where they were.
   * `"/"` is the root.
   * Default: Vite's `base`, or the root where that names an origin.
   */
  base?: string;
};

/** Rewriting unchanged contents would retrigger the watcher. */
function writeIfChanged(path: string, content: string): void {
  if (existsSync(path) && readFileSync(path, "utf8") === content) return;
  writeFileSync(path, content);
}

const KUMIKI_RE = /\.kumiki$/;

const RUNTIME_SPECIFIER = "@kumikijs/runtime";

/** The entry points of the runtime that the page and its compiled modules import. */
const RUNTIME_ENTRIES: ReadonlySet<string> = new Set([
  RUNTIME_SPECIFIER,
  `${RUNTIME_SPECIFIER}/parts`,
  `${RUNTIME_SPECIFIER}/stdlib`,
]);

const FULL_RUNTIME_FLAG = "__KUMIKI_FULL_RUNTIME__";

const VITE_QUERY_RE = /[?&](?:raw|url|worker|sharedworker)(?:&|$)/;

/**
 * The `.kumiki` file a Vite id asks this plugin to compile, or null when the id is not ours.
 * A query still names the compiled module unless it is one of Vite's own: the dev server's `?import`, a `?t=` / `?v=` cache buster, and the `?worker_file` id a worker loads its entry by are all the module itself.
 */
function kumikiFile(id: string): string | null {
  const q = id.indexOf("?");
  const file = q === -1 ? id : id.slice(0, q);
  if (!KUMIKI_RE.test(file)) return null;
  if (q === -1) return file;
  return VITE_QUERY_RE.test(id.slice(q)) ? null : file;
}

/** The source that a program's module is compiled from. */
const sourceOf = (file: string): string =>
  isProgramDirectory(file) ? readProgram(file) : readFileSync(file, "utf8");

/** The module ids of the program directories `file` is one of the files of. */
const programsOf = (file: string): string[] => programsAround(file).map(normalizePath);

/** Whether a module is one that the server runs, which the hook's options say before Vite had environments. */
function isForServer(
  environment: Environment | undefined,
  options: { ssr?: boolean | undefined } | undefined,
): boolean {
  return environment === undefined
    ? options?.ssr === true
    : environment.config.consumer === "server";
}

/** Whether the page may be given what is at `path`, which `server.fs` says. */
function isServed(
  server: ViteDevServer,
  environment: Environment | undefined,
  path: string,
): boolean {
  // Not every release of Vite 5 has the newer of the two, and none takes it a configuration.
  return environment === undefined
    ? vite.isFileServingAllowed(path, server)
    : vite.isFileLoadingAllowed(environment.config, path);
}

/**
 * How `config` resolves an import, in `environment`. Vite writes the condition of its mode as both
 * of the modes, and takes `import` as given. Before it had environments, it took more as given.
 */
function importRules(
  config: ResolvedConfig,
  environment: Environment | undefined,
  forServer: boolean,
): ImportRules {
  const conditions = environment?.config.resolve.conditions ?? [
    "development|production",
    "module",
    forServer ? "node" : "browser",
    ...config.resolve.conditions,
  ];
  const mode = config.isProduction ? "production" : "development";
  return {
    root: config.root,
    conditions: [...conditions.map((c) => (c === "development|production" ? mode : c)), "import"],
    preserveSymlinks: config.resolve.preserveSymlinks,
  };
}

/** Every module graph `server` keeps: one an environment, and one in all before Vite had environments. */
function moduleGraphsOf(
  server: Pick<ViteDevServer, "moduleGraph"> & Partial<Pick<ViteDevServer, "environments">>,
): Array<{ onFileChange(file: string): void }> {
  return server.environments === undefined
    ? [server.moduleGraph]
    : Object.values(server.environments).map((environment) => environment.moduleGraph);
}

/**
 * Where this plugin's own copy of the runtime lives — the fallback for a project that installed `@kumikijs/vite` alone.
 * `@kumikijs/runtime` is a dependency of this package, so it is always on disk; under a strict node_modules layout it is not resolvable *from the project*, and without this the generated `import` would simply fail.
 */
function pluginLocalRuntime(ctx: Rollup.PluginContext, entry: string): string | null {
  try {
    return normalizePath(fileURLToPath(import.meta.resolve(entry)));
  } catch (e) {
    ctx.warn(`${entry} could not be resolved from the plugin: ${(e as Error).message}`);
    return null;
  }
}

/**
 * Whether the runtime that a project at `root` installed, if it did, is of an older release: one
 * that has not every one of {@link RUNTIME_ENTRIES}, so no app compiled here can run with it.
 */
function hasOlderRuntime(root: string): boolean {
  const dir = installedPackage(RUNTIME_SPECIFIER, root);
  if (dir === undefined) return false;
  const { exports }: { exports?: Record<string, unknown> } = JSON.parse(
    readFileSync(join(dir, "package.json"), "utf8"),
  );
  return (
    exports !== undefined &&
    [...RUNTIME_ENTRIES].some((entry) => !(entry.replace(RUNTIME_SPECIFIER, ".") in exports))
  );
}

/**
 * Whether Vite can pre-bundle the runtime that a project at `root` imports. It can for one installed
 * there, and not for one that the project links to or has only as a dependency of this package.
 */
function preBundlesRuntime(root: string): boolean {
  const dir = installedPackage(RUNTIME_SPECIFIER, root);
  return (
    dir !== undefined &&
    normalizePath(realpathSync(dir)).includes("/node_modules/") &&
    !hasOlderRuntime(root)
  );
}

/**
 * Where a diagnostic sits, in the form Rollup and Vite read it.
 * The compiler counts columns from 1, as `kumiki check` prints them; Rollup's `loc.column` counts from 0 (its `line` counts from 1), and Vite's code frame adds it to the offset of the line's start.
 * Every located report goes through here so the overlay's caret lands on the character the compiler named.
 * In a program of several files it is in the one the compiler names, not in the directory.
 */
function locOf(file: string, pos: Pos): { file: string; line: number; column: number } {
  const column = pos.col - 1;
  if (pos.file === undefined) return { file, line: pos.line, column };
  return { file: join(file, pos.file.path), line: pos.file.line, column };
}

/**
 * A diagnostic as `kumiki check` words it. The place is in the words too: a build shows `loc` after
 * the module's id, which for a program in several files is the directory and not the file.
 */
function worded(d: KumikiError): string {
  return `${d.code} ${d.kind} at ${placeOf(d.pos)}: ${d.message}`;
}

/**
 * Render a failure about the author's source that reached us as an exception — a lex or parse error, which carry a position, or a malformed capability manifest, which names a file — as a diagnostic Vite can place.
 * A stack of compiler frames in the overlay tells the author nothing about their source.
 * Anything else is a defect in the toolchain rather than in the source, and is rethrown untouched: its stack and `cause` are the whole of what a bug report would carry, and flattening it to one line would throw that away.
 */
function reportThrown(ctx: Rollup.PluginContext, e: unknown, file: string): never {
  const located = e instanceof ParseError || e instanceof LexError;
  if (!located && !(e instanceof CapabilityManifestError)) throw e;
  const message = `Kumiki compile failed (${file}):\n  ${(e as Error).message}`;
  if (located) {
    const pos = (e as ParseError | LexError).pos;
    ctx.error({ message, id: file, loc: locOf(file, pos) });
  }
  ctx.error({ message, id: file });
}

const PLUGIN_NAME = "vite-plugin-kumiki";

/** What a plugin tells the others of its configuration, which another copy of this package may have made. */
type KumikiPluginApi = { readonly options: KumikiPluginOptions };

/** Each plugin of this name in `plugins`, by what it tells the others, which is nothing for one of an older release. */
const apisIn = (plugins: readonly Plugin[]): Array<KumikiPluginApi | undefined> =>
  plugins.filter(({ name }) => name === PLUGIN_NAME).map(({ api }) => api);

/** The options that several plugins of one configuration compile an app by. */
function sharedOptions(all: readonly KumikiPluginOptions[]): KumikiPluginOptions {
  const given = all.flatMap((options) => Object.entries(options));
  return {
    ...Object.fromEntries(given.filter(([, value]) => value !== undefined)),
    // One that does not inline the runtime has configured the page for apps that carry their own.
    bundle: all.every((options) => options.bundle),
  };
}

/** What a plugin does in one configuration. */
type Role = {
  config?: ResolvedConfig;
  server?: ViteDevServer;
  options: KumikiPluginOptions;
  /** Whether the apps are this plugin's to compile, and not those of another one that comes later. */
  compiles: boolean;
  /** Whether a plugin of an older release, which cannot be told to leave them, compiles the apps before. */
  recompiles: boolean;
  runtimeIsOlder: boolean;
  saidRuntimeIsOlder: boolean;
};

export function kumiki(given: KumikiPluginOptions = {}): Plugin {
  const api: KumikiPluginApi = { options: given };
  const alone: Role = {
    options: given,
    compiles: true,
    recompiles: false,
    runtimeIsOlder: false,
    saidRuntimeIsOlder: false,
  };
  let latest = alone;
  // A dev server that restarts resolves a configuration anew with the plugins it had, and the server before it runs on if that fails.
  const roles = new WeakMap<ResolvedConfig, Role>();
  /** Before Vite had environments, a hook could not tell which configuration it is called for. */
  const roleIn = (environment: Environment | undefined): Role =>
    (environment && roles.get(environment.getTopLevelConfig())) ?? latest;
  return {
    name: PLUGIN_NAME,
    enforce: "pre",
    api,
    configResolved(resolved) {
      const role: Role = {
        ...alone,
        config: resolved,
        runtimeIsOlder: hasOlderRuntime(resolved.root),
      };
      latest = role;
      roles.set(resolved, role);
      const apis = apisIn(resolved.plugins);
      // Some releases of Vite resolve a worker's plugins with the configuration of the page, which does not list them.
      if (!apis.includes(api)) return;
      const sharing = apis.filter((other) => other !== undefined);
      role.compiles = sharing.at(-1) === api;
      role.recompiles = sharing.length < apis.length;
      role.options = sharedOptions(sharing.map((other) => other.options));
      if (!role.compiles || !role.recompiles) return;
      if (apis.at(-1) === undefined) {
        throw new Error(
          `${PLUGIN_NAME}: the plugin of an older @kumikijs/vite comes last in this configuration, where it would compile again what this one has. Update that @kumikijs/vite.`,
        );
      }
      resolved.logger.warn(
        `${PLUGIN_NAME}: this configuration also has the plugin of an older @kumikijs/vite, which compiles each .kumiki file before this one does it again. A file that it cannot compile fails, so update that @kumikijs/vite.`,
      );
    },
    config(user) {
      const root = resolve(user.root ?? ".");
      const shared = {
        // A project with two copies of the runtime on disk (its own install plus a nested one) would otherwise bundle both; the resolution below only guarantees that the compiled module and the app agree.
        resolve: { dedupe: [RUNTIME_SPECIFIER] },
        // Vite has a server import an installed package by its name, which would lead to the older one.
        ...(hasOlderRuntime(root) ? { ssr: { noExternal: [RUNTIME_SPECIFIER] } } : {}),
      };
      if (given.bundle) return shared;
      return {
        ...shared,
        // Every app compiled here carries the parts of the runtime it is mounted with.
        define: { [FULL_RUNTIME_FLAG]: user.define?.[FULL_RUNTIME_FLAG] ?? "false" },
        // A cold dev server reads no `.kumiki` file when it looks for what to pre-bundle: it would find the entry points an app imports late and reload the page, or serve them beside a pre-bundle of the one the page imports, as a second copy.
        optimizeDeps: preBundlesRuntime(root)
          ? { include: [...RUNTIME_ENTRIES] }
          : { exclude: [RUNTIME_SPECIFIER] },
      };
    },
    // A returned function installs after Vite's HTML fallback and before the middleware that serves HTML, so its rewrite is still served.
    configureServer(devServer) {
      (roles.get(devServer.config) ?? latest).server = devServer;
      return undecodablePathFallback(devServer);
    },
    configurePreviewServer: undecodablePathFallback,
    async resolveId(source, importer, opts) {
      const role = roleIn(this.environment);
      if (!role.compiles) return null;
      if (!RUNTIME_ENTRIES.has(source)) {
        const written = kumikiFile(source);
        if (written === null || role.config === undefined) return null;
        const directory = importedDirectory(
          written,
          importer,
          importRules(role.config, this.environment, isForServer(this.environment, opts)),
        );
        return directory === null ? null : normalizePath(directory);
      }
      const resolveOwn = (entry: string) =>
        this.resolve(entry, importer, { ...opts, skipSelf: true });
      // A build that leaves the runtime out says so of the name its own modules import. The rest of the runtime is left out with it, or the build would have a second copy.
      if ((await resolveOwn(RUNTIME_SPECIFIER))?.external) return { id: source, external: true };
      // The project's own resolution wins, so the app and the compiled module share one copy; this only answers when there is nothing to share.
      if (!role.runtimeIsOlder) {
        // An older plugin offers its own copy where the project has none, and withdraws it once this one answers.
        const found = role.recompiles
          ? installedPackage(RUNTIME_SPECIFIER, role.config?.root ?? ".") !== undefined
          : (await resolveOwn(source)) !== null;
        return found ? null : pluginLocalRuntime(this, source);
      }
      if (!role.saidRuntimeIsOlder) {
        role.saidRuntimeIsOlder = true;
        this.warn(
          "this project has an older @kumikijs/runtime than its .kumiki files are compiled for, so they are given the plugin's own copy. Update @kumikijs/runtime to have them use the project's.",
        );
      }
      return pluginLocalRuntime(this, source);
    },
    load(id, opts) {
      const { compiles, server } = roleIn(this.environment);
      if (!compiles) return null;
      const directory = kumikiFile(id);
      if (directory === null || !isProgramDirectory(directory)) return null;
      // Vite asks this of a file it reads itself, for a page and not for code that the server runs.
      if (
        server !== undefined &&
        !isForServer(this.environment, opts) &&
        !isServed(server, this.environment, directory)
      ) {
        return null;
      }
      for (const file of programFilePaths(directory)) this.addWatchFile(join(directory, file));
      // A file the program gets later is not one of those. To the dev server a watched file is also
      // an import of the module, and this module would be importing itself.
      if (server === undefined) this.addWatchFile(directory);
      else server.watcher.add(directory);
      return readProgram(directory);
    },
    // The module of a program directory is the directory's, so Vite finds none for a file of it.
    watchChange(id) {
      const { server } = roleIn(this.environment);
      if (server === undefined) return;
      for (const directory of programsOf(id)) {
        for (const graph of moduleGraphsOf(server)) graph.onFileChange(directory);
      }
    },
    hotUpdate({ file, modules }) {
      const programs = programsOf(file).flatMap((dir) => [
        ...(this.environment.moduleGraph.getModulesByFile(dir) ?? []),
      ]);
      return programs.length === 0 ? undefined : [...new Set([...modules, ...programs])];
    },
    async transform(code, id) {
      const { compiles, recompiles, config, options } = roleIn(this.environment);
      if (!compiles) return null;
      const file = kumikiFile(id);
      if (file === null) return null;
      const source = recompiles ? sourceOf(file) : code;

      // Without the registry, `theme.icons` alone defines the strict-icons domain.
      let iconNames: string[] = [];
      if (options.strictIcons) {
        const registry = await resolveBuiltinIcons(file);
        if (registry) {
          iconNames = Object.keys(registry);
        } else {
          this.warn("strictIcons: @kumikijs/icons not resolved; checking against theme.icons only");
        }
      }

      // Not bounded by Vite's `root`: `kumiki dev` makes the `.kumiki` file's own directory the root so the static `import App` resolves, and a manifest that `kumiki check` reads has to be the manifest the dev server reads. One rule — up to the nearest `package.json` — is the only way every tool agrees about one file.
      let caps: CapabilityLookup;
      try {
        caps = resolveCapabilityManifest(file);
      } catch (e) {
        reportThrown(this, e, file);
      }

      const base = options.base ?? config?.base;
      const baseOpts = {
        runtimeSpecifier: RUNTIME_SPECIFIER,
        exportApp: true,
        ...(options.bundle
          ? { bundle: true as const, readRuntimeBundle: nodeRuntimeBundleReader }
          : { runtimeParts: true as const }),
        ...(base === undefined ? {} : { base }),
        capabilities: caps,
        ...(options.strictA11y ? { strictA11y: true as const } : {}),
        ...(options.strictIcons ? { strictIcons: true as const, iconNames } : {}),
        ...(options.strictSelectorId ? { strictSelectorId: true as const } : {}),
        ...(options.slotTypeKeys ? { slotTypeKeys: true as const } : {}),
      } as const;

      // A lex or parse error leaves `compile` as an exception rather than a result.
      let first: CompileResult;
      try {
        first = compile(source, baseOpts);
      } catch (e) {
        reportThrown(this, e, file);
      }
      // Emitted before the error bail-out: `this.error` throws, and warnings found alongside a fatal error would be lost.
      for (const w of first.warnings) {
        this.warn({
          message: worded(w),
          loc: locOf(file, w.pos),
        });
      }
      if (first.kind !== "ok") {
        const detail = first.errors.map((e) => `  ${worded(e)}`).join("\n");
        const message = `Kumiki compile failed (${file}):\n${detail}`;
        const head = first.errors[0];
        this.error({ message, id: file, ...(head ? { loc: locOf(file, head.pos) } : {}) });
      }

      // Re-codegen with only the icons the first pass used, so unused paths never reach the output.
      let result = first;
      if (first.usedIcons.length > 0) {
        const registry = await resolveBuiltinIcons(file);
        if (registry) {
          const subset: Record<string, string> = {};
          for (const name of first.usedIcons) {
            const path = registry[name];
            if (typeof path === "string") subset[name] = path;
          }
          if (Object.keys(subset).length > 0) {
            const second = compile(source, { ...baseOpts, icons: subset });
            if (second.kind === "ok") result = second;
          }
        }
      }

      if (options.types) writeIfChanged(`${file}.gen.ts`, generateDts(result.program));

      return { code: result.js, map: null };
    },
  };
}

export default kumiki;
